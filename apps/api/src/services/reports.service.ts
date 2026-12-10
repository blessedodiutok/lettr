// Listing reports: anyone signed in can flag a listing they think is a scam,
// misleading, already gone or a duplicate. Admins action or dismiss them.
//  - One open report per person per listing (a second one updates the first).
//  - Enough reports from different people take a sale listing off the market
//    (PENDING_REVIEW) until an admin looks. Rentals only alert admins, so a
//    group of people can't knock a home offline mid-tenancy.

import { MARKETPLACE_RULES } from "@lettr/utils";
import type { Prisma, ReportReason, ReportStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { createError } from "../middleware/errorHandler.js";
import { notify } from "./notify.js";

async function notifyAdmins(title: string, body: string, link: string) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(admins.map((admin) => notify({ userId: admin.id, type: "SYSTEM", title, body, link })));
}

export async function reportListing(listingId: string, reporterId: string, input: { reason: ReportReason; details?: string }) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, include: { property: { select: { title: true } } } });
  if (!listing || listing.status === "DRAFT") throw createError("Listing not found.", 404);
  if (listing.landlordId === reporterId) throw createError("You can't report your own listing.", 409);

  const existing = await prisma.listingReport.findFirst({ where: { listingId, reporterId, status: "OPEN" } });
  const report = existing
    ? await prisma.listingReport.update({ where: { id: existing.id }, data: { reason: input.reason, details: input.details } })
    : await prisma.listingReport.create({ data: { listingId, reporterId, reason: input.reason, details: input.details } });

  const reporters = await prisma.listingReport.groupBy({ by: ["reporterId"], where: { listingId, status: "OPEN" } });
  let held = false;
  if (listing.dealType === "SALE" && listing.status === "ACTIVE" && reporters.length >= MARKETPLACE_RULES.reportsToHold) {
    const result = await prisma.listing.updateMany({
      where: { id: listingId, status: "ACTIVE" },
      data: { status: "PENDING_REVIEW", moderationFlags: { push: "REPORTED" } },
    });
    held = result.count > 0;
  }
  if (!existing || held) {
    await notifyAdmins(
      held ? "Listing held after reports" : "Listing reported",
      `${listing.property.title}: ${input.reason.toLowerCase().replace(/_/g, " ")} (${reporters.length} open report${reporters.length === 1 ? "" : "s"}).`,
      "/admin/reports",
    );
  }
  return { id: report.id, status: report.status, received: true };
}

// ── Admin ──────────────────────────────────────────────────────────────────

export async function listReports(query: { status?: string; page: number; limit: number }) {
  const where: Prisma.ListingReportWhereInput = { status: (query.status as ReportStatus | undefined) ?? "OPEN" };
  const [items, total] = await prisma.$transaction([
    prisma.listingReport.findMany({
      where,
      include: {
        reporter: { select: { id: true, firstName: true, lastName: true, email: true } },
        resolvedBy: { select: { firstName: true, lastName: true } },
        listing: {
          select: {
            id: true,
            status: true,
            dealType: true,
            moderationFlags: true,
            landlord: { select: { id: true, firstName: true, lastName: true, email: true } },
            property: { select: { title: true, neighbourhood: true, state: true } },
            _count: { select: { reports: { where: { status: "OPEN" } } } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.listingReport.count({ where }),
  ]);
  return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
}

/**
 * DISMISS closes this report. SUSPEND_LISTING suspends the listing and closes
 * every open report on it, since they're all answered by the same action.
 */
export async function resolveReport(id: string, adminId: string, input: { action: "DISMISS" | "SUSPEND_LISTING"; resolution: string }) {
  const report = await prisma.listingReport.findUnique({ where: { id }, include: { listing: { include: { property: true } } } });
  if (!report) throw createError("Report not found.", 404);
  if (report.status !== "OPEN") throw createError("This report has already been resolved.", 409);
  const now = new Date();
  const listing = report.listing;

  if (input.action === "SUSPEND_LISTING" && listing.status === "UNDER_OFFER") {
    throw createError("A tenant is committed to this home. Resolve the payment first.", 409);
  }

  await prisma.$transaction(async (tx) => {
    if (input.action === "DISMISS") {
      await tx.listingReport.update({ where: { id }, data: { status: "DISMISSED", resolution: input.resolution, resolvedById: adminId, resolvedAt: now } });
      // A listing held only because of reports goes back live when the last one is dismissed.
      const stillOpen = await tx.listingReport.count({ where: { listingId: listing.id, status: "OPEN" } });
      if (!stillOpen && listing.status === "PENDING_REVIEW" && listing.moderationFlags.every((flag) => flag === "REPORTED")) {
        await tx.listing.update({ where: { id: listing.id }, data: { status: "ACTIVE", moderationFlags: [] } });
      }
    } else {
      await tx.listingReport.updateMany({
        where: { listingId: listing.id, status: "OPEN" },
        data: { status: "ACTIONED", resolution: input.resolution, resolvedById: adminId, resolvedAt: now },
      });
      await tx.listing.update({ where: { id: listing.id }, data: { status: "SUSPENDED", promotedUntil: null } });
      await tx.promotion.updateMany({ where: { listingId: listing.id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
    }
    await tx.adminAction.create({
      data: { adminId, action: `REPORT_${input.action}`, targetType: "LISTING_REPORT", targetId: id, reason: input.resolution, metadata: { listingId: listing.id } },
    });
  });

  if (input.action === "SUSPEND_LISTING") {
    await notify({
      userId: listing.landlordId,
      type: "SYSTEM",
      title: `${listing.property.title} was suspended`,
      body: input.resolution,
      link: "/landlord/listings",
      email: true,
    });
  }
  return { id, status: input.action === "DISMISS" ? "DISMISSED" : "ACTIONED" };
}
