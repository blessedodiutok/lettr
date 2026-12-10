-- CreateEnum
CREATE TYPE "PartnerKind" AS ENUM ('LAWYER', 'SURVEYOR', 'INSPECTOR', 'REGISTRY_AGENT');

-- CreateEnum
CREATE TYPE "VerificationPackage" AS ENUM ('TITLE_SEARCH', 'SURVEY_CHECK', 'FULL_LAND_VERIFICATION');

-- CreateEnum
CREATE TYPE "VerificationRequestStatus" AS ENUM ('AWAITING_PAYMENT', 'PAID', 'ASSIGNED', 'IN_PROGRESS', 'REPORT_SUBMITTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VerificationOutcome" AS ENUM ('CLEAR', 'ISSUES_FOUND', 'UNABLE_TO_VERIFY');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'PARTNER';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "partnerId" TEXT;

-- AlterTable
ALTER TABLE "verification_checks" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requestId" TEXT;

-- CreateTable
CREATE TABLE "verification_partners" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PartnerKind" NOT NULL,
    "licenceNumber" TEXT NOT NULL,
    "regulator" TEXT NOT NULL,
    "states" TEXT[],
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_requests" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "package" "VerificationPackage" NOT NULL,
    "status" "VerificationRequestStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "listingId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requesterIsLister" BOOLEAN NOT NULL,
    "notes" TEXT,
    "price" DECIMAL(14,2) NOT NULL,
    "partnerFee" DECIMAL(14,2) NOT NULL,
    "paymentId" TEXT,
    "partnerId" TEXT,
    "paidAt" TIMESTAMP(3),
    "assignedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "outcome" "VerificationOutcome",
    "summary" TEXT,
    "findings" JSONB,
    "inspectedAt" TIMESTAMP(3),
    "reportFileId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "verification_partners_kind_isActive_idx" ON "verification_partners"("kind", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "verification_requests_reference_key" ON "verification_requests"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "verification_requests_paymentId_key" ON "verification_requests"("paymentId");

-- CreateIndex
CREATE INDEX "verification_requests_status_idx" ON "verification_requests"("status");

-- CreateIndex
CREATE INDEX "verification_requests_listingId_idx" ON "verification_requests"("listingId");

-- CreateIndex
CREATE INDEX "verification_requests_requestedById_idx" ON "verification_requests"("requestedById");

-- CreateIndex
CREATE INDEX "verification_requests_partnerId_status_idx" ON "verification_requests"("partnerId", "status");

-- CreateIndex
CREATE INDEX "users_partnerId_idx" ON "users"("partnerId");

-- CreateIndex
CREATE INDEX "verification_checks_requestId_idx" ON "verification_checks"("requestId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "fk_user_partner" FOREIGN KEY ("partnerId") REFERENCES "verification_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_checks" ADD CONSTRAINT "fk_check_request" FOREIGN KEY ("requestId") REFERENCES "verification_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_request_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_request_requester" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_request_payment" FOREIGN KEY ("paymentId") REFERENCES "marketplace_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_request_partner" FOREIGN KEY ("partnerId") REFERENCES "verification_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_request_reviewer" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written rules the schema language can't express ─────────────────────

-- Money: never negative, and the partner is never paid more than the requester paid.
ALTER TABLE "verification_requests" ADD CONSTRAINT "chk_verification_request_amounts"
  CHECK ("price" >= 0 AND "partnerFee" >= 0 AND "partnerFee" <= "price");

-- Once assigned, a request always has a partner.
ALTER TABLE "verification_requests" ADD CONSTRAINT "chk_verification_request_partner"
  CHECK ("status" IN ('AWAITING_PAYMENT', 'PAID', 'CANCELLED') OR "partnerId" IS NOT NULL);

-- A submitted or completed report always has an outcome, a summary and findings.
ALTER TABLE "verification_requests" ADD CONSTRAINT "chk_verification_request_report"
  CHECK ("status" NOT IN ('REPORT_SUBMITTED', 'COMPLETED') OR ("outcome" IS NOT NULL AND "summary" IS NOT NULL AND "findings" IS NOT NULL));

-- One paid, open request per person, listing and package: a second payment is refunded.
CREATE UNIQUE INDEX "uq_verification_request_open" ON "verification_requests"("listingId", "requestedById", "package")
  WHERE "status" IN ('PAID', 'ASSIGNED', 'IN_PROGRESS', 'REPORT_SUBMITTED');
