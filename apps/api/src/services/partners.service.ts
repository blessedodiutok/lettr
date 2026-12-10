// Verification partner firms and the people at them who sign in (Stage C).
// Admins add a firm, then its staff. Each staff member gets a PARTNER account with no
// usable password and an emailed link to choose one; they see only their firm's work.

import type { CreatePartnerInput } from "@lettr/zod-schemas";
import type { PartnerKind, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { createError } from "../middleware/errorHandler.js";
import { invalidateAccountCache } from "../middleware/auth.js";
import { revokeAllSessions } from "../lib/sessions.js";
import { sendPartnerInvite } from "./auth.service.js";

const MEMBER_SELECT = { id: true, firstName: true, lastName: true, email: true, isActive: true, isEmailVerified: true, lastLoginAt: true } satisfies Prisma.UserSelect;

export function listPartners(query: { kind?: PartnerKind; activeOnly?: boolean }) {
  return prisma.verificationPartner.findMany({
    where: { ...(query.kind && { kind: query.kind }), ...(query.activeOnly && { isActive: true }) },
    include: {
      members: { where: { role: "PARTNER" }, select: MEMBER_SELECT, orderBy: { firstName: "asc" } },
      _count: { select: { requests: { where: { status: { in: ["ASSIGNED", "IN_PROGRESS", "REPORT_SUBMITTED"] } } } } },
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });
}

async function audit(adminId: string, action: string, targetId: string, reason?: string) {
  await prisma.adminAction.create({ data: { adminId, action, targetType: "VERIFICATION_PARTNER", targetId, reason } });
}

export async function createPartner(input: CreatePartnerInput, adminId: string) {
  const partner = await prisma.verificationPartner.create({ data: { ...input, states: [...new Set(input.states)] } });
  await audit(adminId, "PARTNER_CREATED", partner.id, partner.name);
  return partner;
}

export async function updatePartner(id: string, input: Partial<CreatePartnerInput> & { isActive?: boolean }, adminId: string) {
  const existing = await prisma.verificationPartner.findUnique({ where: { id } });
  if (!existing) throw createError("Partner not found.", 404);
  if (input.isActive === false) {
    const open = await prisma.verificationRequest.count({ where: { partnerId: id, status: { in: ["ASSIGNED", "IN_PROGRESS", "REPORT_SUBMITTED"] } } });
    if (open > 0) throw createError(`Reassign or finish this firm's ${open} open verification${open === 1 ? "" : "s"} first.`, 409, { code: "PARTNER_HAS_OPEN_WORK" });
  }
  const partner = await prisma.verificationPartner.update({ where: { id }, data: { ...input, ...(input.states && { states: [...new Set(input.states)] }) } });
  await audit(adminId, input.isActive === false ? "PARTNER_PAUSED" : input.isActive === true && !existing.isActive ? "PARTNER_RESUMED" : "PARTNER_UPDATED", id, partner.name);
  return partner;
}

/** Creates a PARTNER sign-in for someone at the firm and emails them a link to set a password. */
export async function addMember(partnerId: string, input: { firstName: string; lastName: string; email: string }, adminId: string) {
  const partner = await prisma.verificationPartner.findUnique({ where: { id: partnerId } });
  if (!partner) throw createError("Partner not found.", 404);
  if (await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
    throw createError("Someone already uses that email on Lettr. Use their work email instead.", 409, { code: "EMAIL_TAKEN" });
  }
  // Nobody knows this password; the member chooses their own from the email link.
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12);
  const user = await prisma.user.create({
    data: { ...input, role: "PARTNER", partnerId, passwordHash, isEmailVerified: false },
    select: MEMBER_SELECT,
  });
  await audit(adminId, "PARTNER_MEMBER_ADDED", partnerId, `${user.firstName} ${user.lastName} <${user.email}>`);
  await sendPartnerInvite(user, partner.name).catch((error) => console.error("Partner invite email failed:", error));
  return user;
}

/** Sends a fresh set-password link, e.g. when the first one expired. */
export async function resendInvite(partnerId: string, userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, partnerId, role: "PARTNER" }, select: { id: true, email: true, firstName: true, partner: { select: { name: true } } } });
  if (!user) throw createError("Member not found.", 404);
  await sendPartnerInvite(user, user.partner!.name);
  return { sent: true };
}

/** Turns off one person's access. Their firm keeps its work. */
export async function deactivateMember(partnerId: string, userId: string, adminId: string) {
  const updated = await prisma.user.updateMany({ where: { id: userId, partnerId, role: "PARTNER" }, data: { isActive: false } });
  if (updated.count === 0) throw createError("Member not found.", 404);
  await revokeAllSessions(userId);
  invalidateAccountCache(userId);
  await audit(adminId, "PARTNER_MEMBER_DEACTIVATED", partnerId, userId);
  return { id: userId, isActive: false };
}
