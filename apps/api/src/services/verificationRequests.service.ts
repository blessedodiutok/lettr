// Paid verification of sale and land listings (Stage C).
//
// The flow, and who moves it on:
//   AWAITING_PAYMENT  buyer or lister orders a package and is sent to Paystack
//   PAID              the charge is applied (marketplacePayments.service)
//   ASSIGNED          an admin gives it to a licensed partner firm that covers the state
//   IN_PROGRESS       the partner starts work
//   REPORT_SUBMITTED  the partner uploads the signed report and records each finding
//   COMPLETED         an admin approves it; the requester can read it; checks are recorded
//   CANCELLED         an admin stops it at any point before completion; a paid one is refunded
//
// Every move is a conditional update on the current status, so two people acting at once
// can't both succeed. Reports are private: the requester, the assigned firm and admins
// can read them. Only a lister's own CLEAR findings become public checks on the listing,
// and only as a one-line summary; a buyer's report is never shown to anyone else.
// Lettr records what a partner found; it does not guarantee title (see VERIFICATION_RULES.disclaimer).

import { VERIFICATION_RULES, type VerificationCheckKind, type VerificationPackageKey } from "@lettr/utils";
import type { SubmitVerificationReportInput } from "@lettr/zod-schemas";
import type { Prisma, UserRole, VerificationRequestStatus } from "@prisma/client";
import crypto from "node:crypto";
import { landRecordsFor } from "../integrations/landRecords.js";
import { prisma } from "../lib/prisma.js";
import { deleteStoredFile, privateFileAccess, storePrivateFile } from "../lib/storage.js";
import { createError } from "../middleware/errorHandler.js";
import { checkout, refundPayment } from "./marketplacePayments.service.js";
import { notify } from "./notify.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN: VerificationRequestStatus[] = ["PAID", "ASSIGNED", "IN_PROGRESS", "REPORT_SUBMITTED"];
const CHECK_LABELS: Record<VerificationCheckKind, string> = {
  TITLE_DOCUMENT: "Title document",
  REGISTRY_SEARCH: "Land registry search",
  LAND_SURVEY: "Survey plan charting",
  PHYSICAL_INSPECTION: "Site inspection",
};

type Actor = { id: string; role: UserRole };

function packageRule(pkg: string) {
  return VERIFICATION_RULES.packages[pkg as VerificationPackageKey];
}

function newReference() {
  // 30 bits of randomness, shown to people: VR-7K2M9Q. The unique index catches the rare clash.
  return `VR-${crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(6, "0").slice(-6)}`;
}

const PROPERTY_SELECT = {
  id: true,
  title: true,
  propertyType: true,
  address: true,
  neighbourhood: true,
  lga: true,
  state: true,
  sizeInSqm: true,
  titleType: true,
  landDetails: { select: { landUse: true, plots: true } },
} satisfies Prisma.PropertySelect;

const LISTING_SELECT = {
  id: true,
  dealType: true,
  status: true,
  price: true,
  landlordId: true,
  property: { select: PROPERTY_SELECT },
} satisfies Prisma.ListingSelect;

const SUMMARY_SELECT = {
  id: true,
  reference: true,
  package: true,
  status: true,
  requesterIsLister: true,
  price: true,
  paidAt: true,
  assignedAt: true,
  dueAt: true,
  outcome: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  listing: { select: LISTING_SELECT },
  partner: { select: { id: true, name: true, kind: true, regulator: true } },
} satisfies Prisma.VerificationRequestSelect;

const REPORT_SELECT = {
  outcome: true,
  summary: true,
  findings: true,
  inspectedAt: true,
  submittedAt: true,
  completedAt: true,
  reportFileId: true,
} satisfies Prisma.VerificationRequestSelect;

// ── Ordering ───────────────────────────────────────────────────────────────

/** Packages for one listing, with what the viewer already has under way. */
export async function optionsFor(listingId: string, actor: Actor) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: LISTING_SELECT });
  if (!listing) throw createError("Listing not found.", 404);
  const isLister = listing.landlordId === actor.id;
  const open = await prisma.verificationRequest.findMany({
    where: { listingId, requestedById: actor.id, status: { in: OPEN } },
    select: { id: true, reference: true, package: true, status: true },
  });
  return {
    eligible: eligibility(listing, actor) === null,
    reason: eligibility(listing, actor),
    isLister,
    disclaimer: VERIFICATION_RULES.disclaimer,
    packages: Object.entries(VERIFICATION_RULES.packages).map(([pkg, rule]) => ({
      package: pkg,
      label: rule.label,
      description: rule.description,
      price: rule.price,
      turnaroundDays: rule.turnaroundDays,
      checks: rule.checks.map((kind) => ({ kind, label: CHECK_LABELS[kind] })),
      underWay: open.find((item) => item.package === pkg) ?? null,
    })),
  };
}

type ListingForEligibility = { dealType: string; status: string; landlordId: string };

/** Why this person can't order a verification of this listing, or null if they can. */
function eligibility(listing: ListingForEligibility, actor: Actor): string | null {
  if (actor.role === "ADMIN" || actor.role === "PARTNER") return "Admins and partners can't order verifications.";
  if (listing.dealType !== "SALE") return "Verification is for homes and land for sale.";
  const isLister = listing.landlordId === actor.id;
  // Listers can verify before they publish; buyers only what's on the market.
  if (isLister ? ["ARCHIVED", "TAKEN"].includes(listing.status) : listing.status !== "ACTIVE") {
    return "This listing isn't on the market.";
  }
  return null;
}

export async function createRequest(input: { listingId: string; package: VerificationPackageKey; notes?: string }, actor: Actor) {
  const listing = await prisma.listing.findUnique({ where: { id: input.listingId }, select: LISTING_SELECT });
  if (!listing) throw createError("Listing not found.", 404);
  const refusal = eligibility(listing, actor);
  if (refusal) throw createError(refusal, 409, { code: "NOT_ELIGIBLE" });
  const rule = packageRule(input.package);
  if (!rule) throw createError("Choose a verification package.", 400);

  const underWay = await prisma.verificationRequest.findFirst({
    where: { listingId: listing.id, requestedById: actor.id, package: input.package, status: { in: OPEN } },
    select: { id: true, reference: true },
  });
  if (underWay) {
    throw createError(`You already have this verification under way (${underWay.reference}).`, 409, {
      code: "ALREADY_REQUESTED",
      data: { id: underWay.id },
    });
  }

  const request = await prisma.verificationRequest.create({
    data: {
      reference: newReference(),
      package: input.package,
      listingId: listing.id,
      requestedById: actor.id,
      requesterIsLister: listing.landlordId === actor.id,
      notes: input.notes,
      price: rule.price,
      partnerFee: rule.partnerFee,
    },
    select: { id: true, reference: true },
  });

  const payment = await checkout(actor.id, {
    purpose: "VERIFICATION_REPORT",
    listingId: listing.id,
    amount: rule.price,
    description: `${rule.label} (${request.reference}): ${listing.property.title}`,
    metadata: { verificationRequestId: request.id, package: input.package },
    verificationRequest: { connect: { id: request.id } },
  });
  return { ...payment, verificationRequestId: request.id, verificationReference: request.reference };
}

// ── Reading ────────────────────────────────────────────────────────────────

export async function listMine(userId: string) {
  return prisma.verificationRequest.findMany({
    where: { requestedById: userId, status: { not: "AWAITING_PAYMENT" } },
    select: SUMMARY_SELECT,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

async function loadFor(id: string, actor: Actor) {
  const request = await prisma.verificationRequest.findUnique({
    where: { id },
    select: { ...SUMMARY_SELECT, ...REPORT_SELECT, notes: true, requestedById: true, partnerId: true, reviewNote: true, startedAt: true },
  });
  if (!request) throw createError("Verification not found.", 404);
  const canSee =
    actor.role === "ADMIN" ||
    request.requestedById === actor.id ||
    (actor.role === "PARTNER" && request.partnerId !== null && request.partnerId === (await partnerIdOf(actor.id)));
  if (!canSee) throw createError("Verification not found.", 404);
  return request;
}

/** The requester's view: the report only once Lettr has approved it. */
export async function getMine(id: string, actor: Actor) {
  const request = await loadFor(id, actor);
  if (request.requestedById !== actor.id && actor.role !== "ADMIN") throw createError("Verification not found.", 404);
  const released = request.status === "COMPLETED";
  return {
    ...pick(request, Object.keys(SUMMARY_SELECT) as (keyof typeof SUMMARY_SELECT)[]),
    notes: request.notes,
    disclaimer: VERIFICATION_RULES.disclaimer,
    report: released
      ? {
          outcome: request.outcome,
          summary: request.summary,
          findings: request.findings,
          inspectedAt: request.inspectedAt,
          completedAt: request.completedAt,
          hasFile: Boolean(request.reportFileId),
        }
      : null,
  };
}

function pick<T extends object, K extends keyof T>(value: T, keys: K[]) {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<T, K>;
}

/** The signed report file, for the requester (once released), the assigned firm and admins. */
export async function reportFileAccess(id: string, actor: Actor) {
  const request = await loadFor(id, actor);
  if (request.requestedById === actor.id && actor.role !== "ADMIN" && request.status !== "COMPLETED") {
    throw createError("The report isn't ready yet.", 409);
  }
  if (!request.reportFileId) throw createError("No report file has been uploaded.", 404);
  return privateFileAccess(request.reportFileId);
}

// ── Admin ──────────────────────────────────────────────────────────────────

export async function adminList(query: { status?: VerificationRequestStatus; page: number; limit: number }) {
  const where: Prisma.VerificationRequestWhereInput = query.status ? { status: query.status } : { status: { not: "AWAITING_PAYMENT" } };
  const [items, total] = await prisma.$transaction([
    prisma.verificationRequest.findMany({
      where,
      select: { ...SUMMARY_SELECT, submittedAt: true, requestedBy: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.verificationRequest.count({ where }),
  ]);
  return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
}

export async function adminGet(id: string, actor: Actor) {
  const request = await loadFor(id, actor);
  const full = await prisma.verificationRequest.findUniqueOrThrow({
    where: { id },
    select: {
      requestedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      reviewedBy: { select: { firstName: true, lastName: true } },
      payment: { select: { id: true, reference: true, status: true, metadata: true } },
      checks: { select: { id: true, kind: true, status: true, isPublic: true, summary: true } },
    },
  });
  const eligiblePartners = await partnersFor(request.package, request.listing.property.state);
  return { ...request, ...full, hasFile: Boolean(request.reportFileId), eligiblePartners };
}

/** Active firms of the right kind that work in the property's state. */
export function partnersFor(pkg: string, state: string) {
  return prisma.verificationPartner.findMany({
    where: { isActive: true, kind: { in: [...packageRule(pkg).partnerKinds] }, states: { has: state } },
    select: { id: true, name: true, kind: true, regulator: true, _count: { select: { requests: { where: { status: { in: ["ASSIGNED", "IN_PROGRESS"] } } } } } },
    orderBy: { name: "asc" },
  });
}

async function audit(tx: Prisma.TransactionClient, adminId: string, action: string, id: string, reason?: string | null) {
  await tx.adminAction.create({ data: { adminId, action, targetType: "VERIFICATION_REQUEST", targetId: id, reason: reason ?? undefined } });
}

async function notifyPartner(partnerId: string, title: string, body: string, link: string) {
  const members = await prisma.user.findMany({ where: { partnerId, role: "PARTNER", isActive: true }, select: { id: true } });
  await Promise.all(members.map((member) => notify({ userId: member.id, type: "SYSTEM", title, body, link, email: true, actionLabel: "Open the partner portal" })));
}

async function notifyAdmins(title: string, body: string, link: string) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(admins.map((admin) => notify({ userId: admin.id, type: "SYSTEM", title, body, link })));
}

/** Gives a paid request to a partner firm, or moves it to another firm before work starts. */
export async function assign(id: string, partnerId: string, adminId: string, now = new Date()) {
  const request = await prisma.verificationRequest.findUnique({ where: { id }, select: { ...SUMMARY_SELECT, partnerId: true, requestedById: true } });
  if (!request) throw createError("Verification not found.", 404);
  if (request.status !== "PAID" && request.status !== "ASSIGNED") {
    throw createError("Only a paid request that hasn't started can be assigned.", 409, { code: "WRONG_STATUS" });
  }
  const partner = await prisma.verificationPartner.findUnique({ where: { id: partnerId } });
  if (!partner || !partner.isActive) throw createError("Choose an active partner firm.", 400);
  const rule = packageRule(request.package);
  if (!(rule.partnerKinds as readonly string[]).includes(partner.kind)) {
    throw createError(`A ${partner.kind.toLowerCase().replace("_", " ")} firm can't do a ${rule.label.toLowerCase()}.`, 400, { code: "WRONG_PARTNER_KIND" });
  }
  if (!partner.states.includes(request.listing.property.state)) {
    throw createError(`${partner.name} doesn't work in ${request.listing.property.state}.`, 400, { code: "PARTNER_NOT_IN_STATE" });
  }
  const members = await prisma.user.count({ where: { partnerId, role: "PARTNER", isActive: true } });
  if (members === 0) throw createError(`${partner.name} has no one who can sign in yet. Add a member first.`, 409, { code: "PARTNER_HAS_NO_MEMBERS" });

  const dueAt = new Date(now.getTime() + rule.turnaroundDays * DAY_MS);
  await prisma.$transaction(async (tx) => {
    const moved = await tx.verificationRequest.updateMany({
      where: { id, status: { in: ["PAID", "ASSIGNED"] } },
      data: { status: "ASSIGNED", partnerId, assignedAt: now, dueAt },
    });
    if (moved.count === 0) throw createError("This request has moved on. Refresh and try again.", 409, { code: "WRONG_STATUS" });
    await audit(tx, adminId, request.partnerId ? "VERIFICATION_REASSIGNED" : "VERIFICATION_ASSIGNED", id, partner.name);
  });
  await notifyPartner(partnerId, "New verification assigned", `${request.reference}: ${rule.label} in ${request.listing.property.lga}, ${request.listing.property.state}. Due ${dueAt.toDateString()}.`, `/partner/requests/${id}`);
  await notify({
    userId: request.requestedById,
    type: "SYSTEM",
    title: "Your verification has started",
    body: `${request.reference} is with ${partner.name}. Expect the report by ${dueAt.toDateString()}.`,
    link: `/verifications/${id}`,
  });
  return adminGet(id, { id: adminId, role: "ADMIN" });
}

/** Approves a partner's report (releasing it and recording checks), or returns it with a note. */
export async function review(id: string, adminId: string, input: { decision: "APPROVE" | "RETURN"; note?: string }, now = new Date()) {
  const request = await prisma.verificationRequest.findUnique({
    where: { id },
    select: { ...SUMMARY_SELECT, ...REPORT_SELECT, requestedById: true, partnerId: true },
  });
  if (!request) throw createError("Verification not found.", 404);
  if (request.status !== "REPORT_SUBMITTED") throw createError("There's no report waiting for review.", 409, { code: "WRONG_STATUS" });

  if (input.decision === "RETURN") {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.verificationRequest.updateMany({ where: { id, status: "REPORT_SUBMITTED" }, data: { status: "IN_PROGRESS", reviewNote: input.note, reviewedById: adminId } });
      if (moved.count === 0) throw createError("This report has already been reviewed.", 409, { code: "WRONG_STATUS" });
      await audit(tx, adminId, "VERIFICATION_REPORT_RETURNED", id, input.note);
    });
    await notifyPartner(request.partnerId!, "Report returned", `${request.reference}: ${input.note}`, `/partner/requests/${id}`);
    return adminGet(id, { id: adminId, role: "ADMIN" });
  }

  const findings = (request.findings ?? []) as SubmitVerificationReportInput["findings"];
  const expiresAt = new Date(now.getTime() + VERIFICATION_RULES.checkValidityDays * DAY_MS);
  const partnerLabel = request.partner ? `${request.partner.name}${request.partner.regulator ? ` (${request.partner.regulator})` : ""}` : "a Lettr partner";
  await prisma.$transaction(async (tx) => {
    const moved = await tx.verificationRequest.updateMany({
      where: { id, status: "REPORT_SUBMITTED" },
      data: { status: "COMPLETED", completedAt: now, reviewedById: adminId, reviewNote: input.note },
    });
    if (moved.count === 0) throw createError("This report has already been reviewed.", 409, { code: "WRONG_STATUS" });
    for (const finding of findings) {
      if (finding.result === "NOT_CHECKED") continue;
      const passed = finding.result === "CONFIRMED";
      await tx.verificationCheck.create({
        data: {
          kind: finding.kind,
          status: passed ? "PASSED" : "FAILED",
          propertyId: request.listing.property.id,
          provider: request.partner?.name ?? "LETTR",
          // The public line never repeats the partner's notes, which can name people.
          summary: passed ? `${CHECK_LABELS[finding.kind]} confirmed by ${partnerLabel} on ${now.toDateString()}` : `${CHECK_LABELS[finding.kind]}: problem found`,
          findings: finding as unknown as Prisma.InputJsonValue,
          requestId: id,
          isPublic: request.requesterIsLister && passed,
          performedById: adminId,
          completedAt: now,
          expiresAt,
        },
      });
    }
    await audit(tx, adminId, "VERIFICATION_REPORT_APPROVED", id, input.note);
  });

  await notify({
    userId: request.requestedById,
    type: "SYSTEM",
    title: "Your verification report is ready",
    body: `${request.reference}: ${request.summary}`,
    link: `/verifications/${id}`,
    email: true,
    actionLabel: "Read the report",
  });
  if (request.outcome === "ISSUES_FOUND") {
    await notifyAdmins(
      "Verification found problems",
      `${request.reference} on "${request.listing.property.title}" found problems. Review the listing.`,
      `/admin/listings?search=${encodeURIComponent(request.listing.id)}`,
    );
  }
  return adminGet(id, { id: adminId, role: "ADMIN" });
}

/** Stops a request before it completes. A paid one is refunded in full. */
export async function cancel(id: string, adminId: string, reason: string, now = new Date()) {
  const request = await prisma.verificationRequest.findUnique({ where: { id }, select: { ...SUMMARY_SELECT, paymentId: true, partnerId: true, requestedById: true } });
  if (!request) throw createError("Verification not found.", 404);
  if (request.status === "COMPLETED" || request.status === "CANCELLED") throw createError("This verification is finished.", 409, { code: "WRONG_STATUS" });
  await prisma.$transaction(async (tx) => {
    const moved = await tx.verificationRequest.updateMany({
      where: { id, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      data: { status: "CANCELLED", cancelledAt: now, cancelReason: reason },
    });
    if (moved.count === 0) throw createError("This verification is finished.", 409, { code: "WRONG_STATUS" });
    await audit(tx, adminId, "VERIFICATION_CANCELLED", id, reason);
  });
  // Refund after the status change: refund() also cancels, which is then a no-op.
  const refunded = request.paymentId ? await refundPayment(request.paymentId, `Verification ${request.reference} was cancelled: ${reason}`) : false;
  if (!refunded && request.status !== "AWAITING_PAYMENT") {
    await notify({ userId: request.requestedById, type: "SYSTEM", title: "Verification cancelled", body: `${request.reference}: ${reason}`, link: `/verifications/${id}` });
  }
  if (request.partnerId) await notifyPartner(request.partnerId, "Verification cancelled", `${request.reference} was cancelled. Stop any work on it.`, `/partner/requests/${id}`);
  return adminGet(id, { id: adminId, role: "ADMIN" });
}

// ── Partner portal ─────────────────────────────────────────────────────────

async function partnerIdOf(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { partnerId: true, role: true } });
  return user?.role === "PARTNER" ? user.partnerId : null;
}

async function requirePartner(actor: Actor) {
  const partnerId = await partnerIdOf(actor.id);
  if (!partnerId) throw createError("Your account isn't linked to a partner firm.", 403, { code: "NOT_A_PARTNER" });
  const partner = await prisma.verificationPartner.findUnique({ where: { id: partnerId }, select: { id: true, name: true, isActive: true } });
  if (!partner?.isActive) throw createError("Your firm's partnership is paused. Contact Lettr.", 403, { code: "PARTNER_INACTIVE" });
  return partner;
}

export async function partnerQueue(actor: Actor, query: { status?: VerificationRequestStatus }) {
  const partner = await requirePartner(actor);
  const statuses: VerificationRequestStatus[] = query.status ? [query.status] : ["ASSIGNED", "IN_PROGRESS", "REPORT_SUBMITTED", "COMPLETED"];
  const items = await prisma.verificationRequest.findMany({
    where: { partnerId: partner.id, status: { in: statuses } },
    select: { ...SUMMARY_SELECT, submittedAt: true, reviewNote: true },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }],
    take: 200,
  });
  return { partner, items };
}

/** What the firm needs to do the work. No requester details: Lettr arranges site access. */
export async function partnerGet(id: string, actor: Actor) {
  await requirePartner(actor);
  const request = await loadFor(id, actor);
  const property = await prisma.property.findUniqueOrThrow({
    where: { id: request.listing.property.id },
    select: { ...PROPERTY_SELECT, titleReference: true, latitude: true, longitude: true, landlord: { select: { firstName: true, lastName: true } } },
  });
  const rule = packageRule(request.package);
  return {
    ...request,
    requestedById: undefined,
    property,
    checks: rule.checks.map((kind) => ({ kind, label: CHECK_LABELS[kind] })),
    landRecords: (({ adapter: _adapter, ...rest }) => rest)(landRecordsFor(property.state)),
    hasFile: Boolean(request.reportFileId),
    reportFileId: undefined,
  };
}

async function partnerOwned(id: string, actor: Actor) {
  const partner = await requirePartner(actor);
  const request = await prisma.verificationRequest.findUnique({ where: { id }, select: { id: true, reference: true, status: true, package: true, partnerId: true, reportFileId: true } });
  if (!request || request.partnerId !== partner.id) throw createError("Verification not found.", 404);
  return { partner, request };
}

export async function start(id: string, actor: Actor, now = new Date()) {
  await partnerOwned(id, actor);
  const moved = await prisma.verificationRequest.updateMany({ where: { id, status: "ASSIGNED" }, data: { status: "IN_PROGRESS", startedAt: now } });
  if (moved.count === 0) throw createError("Only an assigned request can be started.", 409, { code: "WRONG_STATUS" });
  return partnerGet(id, actor);
}

/** Runs the electronic land-records search for the property's state, where one is connected. */
export async function registrySearch(id: string, actor: Actor) {
  const { request } = await partnerOwned(id, actor);
  if (request.status !== "IN_PROGRESS") throw createError("Start the work first.", 409, { code: "WRONG_STATUS" });
  const listing = await prisma.verificationRequest.findUniqueOrThrow({ where: { id }, select: { listing: { select: { property: { select: { state: true, lga: true, titleType: true, titleReference: true } } } } } });
  const records = landRecordsFor(listing.listing.property.state);
  if (!records.automated) throw createError(records.guidance, 501, { code: "NO_REGISTRY_CONNECTION" });
  return records.adapter.searchTitle(listing.listing.property);
}

const WORKING: VerificationRequestStatus[] = ["ASSIGNED", "IN_PROGRESS"];

export async function uploadReportFile(id: string, actor: Actor, file: Express.Multer.File) {
  const { request } = await partnerOwned(id, actor);
  if (!WORKING.includes(request.status)) throw createError("The report can't be changed now.", 409, { code: "WRONG_STATUS" });
  const stored = await storePrivateFile(file.buffer, "verification-reports", file.mimetype);
  const moved = await prisma.verificationRequest.updateMany({ where: { id, status: { in: WORKING } }, data: { reportFileId: stored.publicId } });
  if (moved.count === 0) {
    await deleteStoredFile(stored.publicId).catch(() => undefined);
    throw createError("The report can't be changed now.", 409, { code: "WRONG_STATUS" });
  }
  if (request.reportFileId) await deleteStoredFile(request.reportFileId).catch((error) => console.error("Old report file not deleted:", error));
  return { hasFile: true };
}

/** The partner's findings must cover each check in the package once, and agree with the outcome. */
export function assertReportMatchesPackage(pkg: string, input: SubmitVerificationReportInput) {
  const expected = [...packageRule(pkg).checks].sort();
  const given = input.findings.map((finding) => finding.kind).sort();
  if (expected.join() !== given.join()) {
    throw createError(`Record one finding for each check: ${expected.map((kind) => CHECK_LABELS[kind]).join(", ")}.`, 400, { code: "FINDINGS_MISMATCH" });
  }
  const results: string[] = input.findings.map((finding) => finding.result);
  if (input.outcome === "CLEAR" && results.some((result) => result !== "CONFIRMED")) {
    throw createError("A clear report needs every check confirmed.", 400, { code: "OUTCOME_MISMATCH" });
  }
  if (input.outcome === "ISSUES_FOUND" && !results.includes("PROBLEM")) {
    throw createError("Say which check found the problem.", 400, { code: "OUTCOME_MISMATCH" });
  }
  if (input.outcome === "UNABLE_TO_VERIFY" && !results.includes("NOT_CHECKED")) {
    throw createError("Mark the checks you couldn't complete as not checked.", 400, { code: "OUTCOME_MISMATCH" });
  }
}

export async function submitReport(id: string, actor: Actor, input: SubmitVerificationReportInput, now = new Date()) {
  const { request } = await partnerOwned(id, actor);
  if (request.status !== "IN_PROGRESS") throw createError("Start the work before submitting a report.", 409, { code: "WRONG_STATUS" });
  if (!request.reportFileId) throw createError("Upload the signed report first.", 409, { code: "REPORT_FILE_REQUIRED" });
  assertReportMatchesPackage(request.package, input);
  const moved = await prisma.verificationRequest.updateMany({
    where: { id, status: "IN_PROGRESS" },
    data: {
      status: "REPORT_SUBMITTED",
      outcome: input.outcome,
      summary: input.summary,
      findings: input.findings as unknown as Prisma.InputJsonValue,
      inspectedAt: input.inspectedAt,
      submittedAt: now,
      submittedById: actor.id,
    },
  });
  if (moved.count === 0) throw createError("This report has already been submitted.", 409, { code: "WRONG_STATUS" });
  await notifyAdmins("Verification report to review", `${request.reference}: ${input.summary}`, `/admin/verification-requests/${id}`);
  return partnerGet(id, actor);
}
