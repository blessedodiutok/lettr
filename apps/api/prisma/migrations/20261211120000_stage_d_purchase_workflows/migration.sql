-- CreateEnum
CREATE TYPE "PurchaseOfferStatus" AS ENUM ('SUBMITTED', 'COUNTERED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PurchaseFinancing" AS ENUM ('CASH', 'MORTGAGE');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('AWAITING_RESERVATION', 'RESERVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseMilestoneKind" AS ENUM ('RESERVATION_DEPOSIT', 'INSTALMENT', 'BALANCE');

-- CreateEnum
CREATE TYPE "PurchaseMilestoneStatus" AS ENUM ('PENDING', 'FUNDED', 'RELEASE_REQUESTED', 'RELEASED', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MortgageStatus" AS ENUM ('NOT_STARTED', 'PREQUALIFIED', 'SUBMITTED', 'APPROVED', 'DECLINED');

-- CreateTable
CREATE TABLE "purchase_offers" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "counterAmount" DECIMAL(16,2),
    "financing" "PurchaseFinancing" NOT NULL DEFAULT 'CASH',
    "message" TEXT,
    "status" "PurchaseOfferStatus" NOT NULL DEFAULT 'SUBMITTED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_transactions" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "agreedPrice" DECIMAL(16,2) NOT NULL,
    "plan" TEXT NOT NULL,
    "financing" "PurchaseFinancing" NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'AWAITING_RESERVATION',
    "escrowProvider" TEXT NOT NULL,
    "escrowAccountRef" TEXT,
    "trusteeProvider" TEXT,
    "trusteeRef" TEXT,
    "mortgageProvider" TEXT,
    "mortgageRef" TEXT,
    "mortgageStatus" "MortgageStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "reservationDueAt" TIMESTAMP(3) NOT NULL,
    "reservedUntil" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_milestones" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "kind" "PurchaseMilestoneKind" NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "PurchaseMilestoneStatus" NOT NULL DEFAULT 'PENDING',
    "providerRef" TEXT,
    "fundedAt" TIMESTAMP(3),
    "releaseRequestedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_events" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_offers_listingId_status_idx" ON "purchase_offers"("listingId", "status");

-- CreateIndex
CREATE INDEX "purchase_offers_buyerId_idx" ON "purchase_offers"("buyerId");

-- CreateIndex
CREATE INDEX "purchase_offers_sellerId_idx" ON "purchase_offers"("sellerId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_transactions_reference_key" ON "purchase_transactions"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_transactions_offerId_key" ON "purchase_transactions"("offerId");

-- CreateIndex
CREATE INDEX "purchase_transactions_listingId_idx" ON "purchase_transactions"("listingId");

-- CreateIndex
CREATE INDEX "purchase_transactions_buyerId_idx" ON "purchase_transactions"("buyerId");

-- CreateIndex
CREATE INDEX "purchase_transactions_sellerId_idx" ON "purchase_transactions"("sellerId");

-- CreateIndex
CREATE INDEX "purchase_transactions_status_idx" ON "purchase_transactions"("status");

-- CreateIndex
CREATE INDEX "purchase_milestones_status_idx" ON "purchase_milestones"("status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_milestones_transactionId_sequence_key" ON "purchase_milestones"("transactionId", "sequence");

-- CreateIndex
CREATE INDEX "purchase_events_transactionId_idx" ON "purchase_events"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_events_provider_providerEventId_key" ON "purchase_events"("provider", "providerEventId");

-- AddForeignKey
ALTER TABLE "purchase_offers" ADD CONSTRAINT "fk_purchase_offer_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_offers" ADD CONSTRAINT "fk_purchase_offer_buyer" FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_offers" ADD CONSTRAINT "fk_purchase_offer_seller" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_transactions" ADD CONSTRAINT "fk_purchase_offer" FOREIGN KEY ("offerId") REFERENCES "purchase_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_transactions" ADD CONSTRAINT "fk_purchase_listing" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_transactions" ADD CONSTRAINT "fk_purchase_buyer" FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_transactions" ADD CONSTRAINT "fk_purchase_seller" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_milestones" ADD CONSTRAINT "fk_milestone_transaction" FOREIGN KEY ("transactionId") REFERENCES "purchase_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_events" ADD CONSTRAINT "fk_purchase_event_transaction" FOREIGN KEY ("transactionId") REFERENCES "purchase_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written rules the schema language can't express ─────────────────────

ALTER TABLE "purchase_offers" ADD CONSTRAINT "chk_purchase_offer_amounts"
  CHECK ("amount" > 0 AND ("counterAmount" IS NULL OR "counterAmount" > 0) AND ("status" <> 'COUNTERED' OR "counterAmount" IS NOT NULL));

ALTER TABLE "purchase_transactions" ADD CONSTRAINT "chk_purchase_price" CHECK ("agreedPrice" > 0);

ALTER TABLE "purchase_milestones" ADD CONSTRAINT "chk_purchase_milestone_amount" CHECK ("amount" > 0);

-- One open offer per buyer per listing.
CREATE UNIQUE INDEX "uq_purchase_offer_open" ON "purchase_offers"("listingId", "buyerId")
  WHERE "status" IN ('SUBMITTED', 'COUNTERED');

-- A property can be in only one live purchase at a time.
CREATE UNIQUE INDEX "uq_purchase_live_per_listing" ON "purchase_transactions"("listingId")
  WHERE "status" IN ('AWAITING_RESERVATION', 'RESERVED', 'IN_PROGRESS');
