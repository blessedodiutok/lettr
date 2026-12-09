-- Stage B: sale and land listings, lister types, promotions, listing fees,
-- listing reports and verification checks. Additive, apart from making the
-- rent columns optional for sale listings (a CHECK keeps them required for rentals).

-- CreateEnum
CREATE TYPE "DealType" AS ENUM ('RENT', 'SALE');

-- CreateEnum
CREATE TYPE "ListerType" AS ENUM ('OWNER', 'AGENT', 'DEVELOPER');

-- CreateEnum
CREATE TYPE "TitleType" AS ENUM ('CERTIFICATE_OF_OCCUPANCY', 'GOVERNORS_CONSENT', 'REGISTERED_CONVEYANCE', 'DEED_OF_ASSIGNMENT', 'GAZETTE', 'EXCISION', 'SURVEY_PLAN_ONLY', 'OTHER');

-- CreateEnum
CREATE TYPE "LandUse" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'MIXED_USE', 'AGRICULTURAL', 'INDUSTRIAL');

-- CreateEnum
CREATE TYPE "LandTerrain" AS ENUM ('DRY', 'WETLAND', 'MIXED');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('RENT', 'LISTING_FEE', 'PROMOTION', 'AGENT_SUBSCRIPTION', 'DEVELOPER_SUBSCRIPTION', 'VERIFICATION_REPORT', 'RESERVATION_DEPOSIT');

-- CreateEnum
CREATE TYPE "MarketplacePaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PromotionPlan" AS ENUM ('FEATURED_7_DAYS', 'FEATURED_30_DAYS');

-- CreateEnum
CREATE TYPE "PromotionStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('SCAM', 'MISLEADING', 'ALREADY_TAKEN', 'DUPLICATE', 'WRONG_PRICE', 'OFFENSIVE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "VerificationKind" AS ENUM ('IDENTITY', 'OWNERSHIP', 'TITLE_DOCUMENT', 'LAND_SURVEY', 'REGISTRY_SEARCH', 'PHYSICAL_INSPECTION', 'AGENT_REGISTRATION');

-- CreateEnum
CREATE TYPE "VerificationCheckStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ListingStatus" ADD VALUE 'PENDING_REVIEW';
ALTER TYPE "ListingStatus" ADD VALUE 'EXPIRED';

-- AlterEnum
ALTER TYPE "PropertyType" ADD VALUE 'LAND';

-- AlterTable
ALTER TABLE "landlord_profiles" ADD COLUMN     "cacNumber" TEXT,
ADD COLUMN     "listerType" "ListerType" NOT NULL DEFAULT 'OWNER',
ADD COLUMN     "officeAddress" TEXT,
ADD COLUMN     "professionalLicence" TEXT;

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "authorityConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "dealType" "DealType" NOT NULL DEFAULT 'RENT',
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "isPriceNegotiable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "moderationFlags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "price" DECIMAL(14,2),
ADD COLUMN     "promotedUntil" TIMESTAMP(3),
ALTER COLUMN "annualRent" DROP NOT NULL,
ALTER COLUMN "cautionFee" DROP NOT NULL;

-- Every existing listing is a rental: its headline price is its annual rent.
UPDATE "listings" SET "price" = "annualRent" WHERE "price" IS NULL;
ALTER TABLE "listings" ALTER COLUMN "price" SET NOT NULL;

-- Rentals must keep complete rent terms, and price mirrors the annual rent,
-- so every rental workflow can rely on them. Sale listings carry only a price.
ALTER TABLE "listings" ADD CONSTRAINT "listings_rent_terms_check"
  CHECK ("dealType" <> 'RENT' OR ("annualRent" IS NOT NULL AND "cautionFee" IS NOT NULL AND "price" = "annualRent"));
ALTER TABLE "listings" ADD CONSTRAINT "listings_price_positive_check" CHECK ("price" > 0);

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "titleReference" TEXT,
ADD COLUMN     "titleType" "TitleType";

-- CreateTable
CREATE TABLE "land_details" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "landUse" "LandUse" NOT NULL,
    "plots" DECIMAL(8,2),
    "terrain" "LandTerrain",
    "isFenced" BOOLEAN NOT NULL DEFAULT false,
    "hasRoadAccess" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "land_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketplace_payments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL,
    "status" "MarketplacePaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "description" TEXT NOT NULL,
    "listingId" TEXT,
    "reference" TEXT NOT NULL,
    "paystackAccessCode" TEXT,
    "paystackData" JSONB,
    "metadata" JSONB,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketplace_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "purchasedById" TEXT NOT NULL,
    "plan" "PromotionPlan" NOT NULL,
    "status" "PromotionStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listing_reports" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "listing_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_checks" (
    "id" TEXT NOT NULL,
    "kind" "VerificationKind" NOT NULL,
    "status" "VerificationCheckStatus" NOT NULL DEFAULT 'REQUESTED',
    "userId" TEXT,
    "propertyId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'LETTR',
    "summary" TEXT,
    "findings" JSONB,
    "reportUrl" TEXT,
    "performedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_checks_pkey" PRIMARY KEY ("id")
);

-- A check is about one user or one property, never both or neither.
ALTER TABLE "verification_checks" ADD CONSTRAINT "verification_checks_one_subject_check"
  CHECK (num_nonnulls("userId", "propertyId") = 1);

-- CreateIndex
CREATE UNIQUE INDEX "land_details_propertyId_key" ON "land_details"("propertyId");

-- CreateIndex
CREATE INDEX "land_details_landUse_idx" ON "land_details"("landUse");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_payments_reference_key" ON "marketplace_payments"("reference");

-- CreateIndex
CREATE INDEX "marketplace_payments_userId_idx" ON "marketplace_payments"("userId");

-- CreateIndex
CREATE INDEX "marketplace_payments_listingId_idx" ON "marketplace_payments"("listingId");

-- CreateIndex
CREATE INDEX "marketplace_payments_purpose_status_idx" ON "marketplace_payments"("purpose", "status");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_paymentId_key" ON "promotions"("paymentId");

-- CreateIndex
CREATE INDEX "promotions_listingId_idx" ON "promotions"("listingId");

-- CreateIndex
CREATE INDEX "promotions_status_endsAt_idx" ON "promotions"("status", "endsAt");

-- CreateIndex
CREATE INDEX "listing_reports_listingId_idx" ON "listing_reports"("listingId");

-- CreateIndex
CREATE INDEX "listing_reports_status_idx" ON "listing_reports"("status");

-- CreateIndex
CREATE INDEX "verification_checks_propertyId_idx" ON "verification_checks"("propertyId");

-- CreateIndex
CREATE INDEX "verification_checks_userId_idx" ON "verification_checks"("userId");

-- CreateIndex
CREATE INDEX "verification_checks_kind_status_idx" ON "verification_checks"("kind", "status");

-- CreateIndex
CREATE INDEX "landlord_profiles_listerType_idx" ON "landlord_profiles"("listerType");

-- CreateIndex
CREATE INDEX "listings_status_dealType_price_idx" ON "listings"("status", "dealType", "price");

-- CreateIndex
CREATE INDEX "listings_promotedUntil_idx" ON "listings"("promotedUntil");

-- CreateIndex
CREATE INDEX "listings_expiresAt_idx" ON "listings"("expiresAt");

-- AddForeignKey
ALTER TABLE "land_details" ADD CONSTRAINT "fk_land_details_property" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_payments" ADD CONSTRAINT "fk_marketplace_payment_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_payments" ADD CONSTRAINT "fk_marketplace_payment_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "fk_promotion_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "fk_promotion_user" FOREIGN KEY ("purchasedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "fk_promotion_payment" FOREIGN KEY ("paymentId") REFERENCES "marketplace_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_reports" ADD CONSTRAINT "fk_report_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_reports" ADD CONSTRAINT "fk_report_reporter" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_reports" ADD CONSTRAINT "fk_report_resolver" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_checks" ADD CONSTRAINT "fk_check_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_checks" ADD CONSTRAINT "fk_check_property" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_checks" ADD CONSTRAINT "fk_check_performer" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

