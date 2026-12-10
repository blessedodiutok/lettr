// Verification checks: the groundwork for title, survey and agent checks.
// Today an admin records each check by hand (provider "LETTR"). Later a partner
// firm or registry search fills in the same record, and a paid
// Stage C verification request creates them when its report is approved. Only the one-line summary of a
// PASSED check is ever shown publicly; findings stay private.

import type { Prisma, VerificationCheckStatus, VerificationKind } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { createError } from "../middleware/errorHandler.js";

const INCLUDE = {
  user: { select: { id: true, firstName: true, lastName: true, email: true } },
  property: { select: { id: true, title: true, propertyType: true, lga: true, state: true, titleType: true, titleReference: true } },
  performedBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.VerificationCheckInclude;

export async function listChecks(query: { status?: string; page: number; limit: number }) {
  const where: Prisma.VerificationCheckWhereInput = query.status ? { status: query.status as VerificationCheckStatus } : {};
  const [items, total] = await prisma.$transaction([
    prisma.verificationCheck.findMany({ where, include: INCLUDE, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
    prisma.verificationCheck.count({ where }),
  ]);
  return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
}

const DONE: VerificationCheckStatus[] = ["PASSED", "FAILED", "CANCELLED"];

export async function createCheck(
  adminId: string,
  input: { propertyId?: string; userId?: string; kind: VerificationKind; status: VerificationCheckStatus; summary?: string },
) {
  if (input.propertyId && !(await prisma.property.findUnique({ where: { id: input.propertyId }, select: { id: true } }))) {
    throw createError("Property not found.", 404);
  }
  if (input.userId && !(await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } }))) {
    throw createError("User not found.", 404);
  }
  return prisma.$transaction(async (tx) => {
    const check = await tx.verificationCheck.create({
      data: {
        kind: input.kind,
        status: input.status,
        propertyId: input.propertyId,
        userId: input.userId,
        summary: input.summary,
        performedById: adminId,
        completedAt: DONE.includes(input.status) ? new Date() : null,
      },
      include: INCLUDE,
    });
    await tx.adminAction.create({ data: { adminId, action: `CHECK_${input.status}`, targetType: "VERIFICATION_CHECK", targetId: check.id, reason: input.summary } });
    return check;
  });
}

export async function updateCheck(id: string, adminId: string, input: { status: Exclude<VerificationCheckStatus, "REQUESTED">; summary?: string }) {
  const check = await prisma.verificationCheck.findUnique({ where: { id } });
  if (!check) throw createError("Check not found.", 404);
  if (DONE.includes(check.status)) throw createError("This check is finished. Record a new one instead.", 409);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.verificationCheck.update({
      where: { id },
      data: { status: input.status, summary: input.summary ?? check.summary, performedById: adminId, completedAt: DONE.includes(input.status) ? new Date() : null },
      include: INCLUDE,
    });
    await tx.adminAction.create({ data: { adminId, action: `CHECK_${input.status}`, targetType: "VERIFICATION_CHECK", targetId: id, reason: input.summary } });
    return updated;
  });
}

/** Passed, unexpired, public checks on a property, for the listing page. A buyer's own report is never public. */
export function publicChecksFor(propertyId: string, now = new Date()) {
  return prisma.verificationCheck.findMany({
    where: { propertyId, status: "PASSED", isPublic: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { kind: true, summary: true, provider: true, completedAt: true },
    orderBy: { completedAt: "desc" },
  });
}
