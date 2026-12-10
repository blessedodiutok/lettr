// Shapes of API responses as the web app uses them.
// Enums and constants come from @lettr/types; these describe enriched payloads.

import type { MoveInCost } from "@lettr/utils";

export type Role = "LANDLORD" | "TENANT" | "ADMIN" | "PARTNER";
export type ListingStatus = "DRAFT" | "PENDING_REVIEW" | "ACTIVE" | "UNDER_OFFER" | "TAKEN" | "SUSPENDED" | "ARCHIVED" | "EXPIRED";
export type DealType = "RENT" | "SALE";
export type ListerType = "OWNER" | "AGENT" | "DEVELOPER";
export type InquiryStatus =
  | "OPEN"
  | "RESPONDED"
  | "INSPECTION_SCHEDULED"
  | "INSPECTION_COMPLETED"
  | "OFFER_MADE"
  | "ACCEPTED"
  | "DECLINED"
  | "EXPIRED";
export type PaymentStatus = "PENDING" | "PROCESSING" | "IN_ESCROW" | "RELEASED" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED";
export type VerificationStatus = "UNVERIFIED" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED";

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export interface LandlordProfile {
  listerType: ListerType;
  cacNumber: string | null;
  professionalLicence: string | null;
  officeAddress: string | null;
  businessName: string | null;
  bio: string | null;
  verificationStatus: VerificationStatus;
  rejectionReason: string | null;
  averageRating: number;
  totalReviews: number;
  totalRentalsCompleted: number;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankAccountVerifiedAt: string | null;
}

export interface TenantProfile {
  occupation: string | null;
  employerName: string | null;
  monthlyIncome: number | null;
  numberOfOccupants: number | null;
  hasPets: boolean;
  petDescription: string | null;
  smokingHousehold: boolean;
  previousAddress: string | null;
  reasonForMoving: string | null;
  nextOfKinName: string | null;
  nextOfKinPhone: string | null;
  nextOfKinRelation: string | null;
  averageRating: number;
  totalReviews: number;
}

export interface Me extends Person {
  email: string;
  phone: string | null;
  role: Role;
  isEmailVerified: boolean;
  isActive: boolean;
  createdAt: string;
  landlordProfile: LandlordProfile | null;
  tenantProfile: TenantProfile | null;
  /** Set for PARTNER accounts: the verification firm they work for. */
  partner?: { id: string; name: string; kind: string } | null;
}

export interface Photo {
  id: string;
  url: string;
  altText: string | null;
  isCover: boolean;
  displayOrder: number;
}

export interface Property {
  id: string;
  title: string;
  description: string;
  propertyType: string;
  address: string;
  neighbourhood: string;
  lga: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  bedrooms: number;
  bathrooms: number;
  toilets: number;
  parkingSpaces: number;
  sizeInSqm: number | null;
  isFurnished: boolean;
  isServiced: boolean;
  isNewBuild: boolean;
  yearBuilt: number | null;
  photos: Photo[];
  amenities: Array<{ type: string; notes: string | null }>;
  titleType: string | null;
  /** Only the lister and admins see this; it's null for everyone else. */
  titleReference: string | null;
  landDetails: LandDetails | null;
}

export interface LandDetails {
  landUse: string;
  plots: number | null;
  terrain: string | null;
  isFenced: boolean;
  hasRoadAccess: boolean;
}

/** A passed check shown on a listing, e.g. a title document Lettr has sighted. */
export interface PublicCheck {
  kind: string;
  summary: string | null;
  provider: string;
  completedAt: string | null;
}

export interface Listing {
  id: string;
  propertyId: string;
  landlordId: string;
  status: ListingStatus;
  dealType: DealType;
  /** Annual rent for a rental, asking price for a sale. */
  price: number;
  isPriceNegotiable: boolean;
  /** Null for sales. */
  annualRent: number | null;
  cautionFee: number | null;
  serviceCharge: number;
  legalFee: number;
  availableFrom: string;
  expiresAt: string | null;
  promotedUntil: string | null;
  moderationFlags: string[];
  authorityConfirmedAt: string | null;
  minimumLeaseTerm: number;
  maximumOccupants: number | null;
  petsAllowed: boolean;
  smokingAllowed: boolean;
  requiresEmployment: boolean;
  requiresGuarantor: boolean;
  additionalRequirements: string | null;
  viewCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  property: Property;
  landlord: Person & {
    createdAt: string;
    landlordProfile: Pick<LandlordProfile, "verificationStatus" | "averageRating" | "totalReviews" | "totalRentalsCompleted" | "businessName" | "listerType"> | null;
  };
  /** What a tenant pays to move in. Null for sales. */
  moveInCost: MoveInCost | null;
  isSaved: boolean;
  openInquiries?: number;
  savedCount?: number;
  /** Lister's dashboard: publishing this sale needs the listing fee first. */
  listingFeeRequired?: boolean;
  /** Listing page: passed verification checks. */
  checks?: PublicCheck[];
}

export interface Paginated<T> {
  pagination: { page: number; limit: number; total: number; totalPages: number };
  listings?: T[];
  items?: T[];
  /** Search only: promoted listings shown above the results on page one. */
  featured?: T[];
}

export interface ListingSummary {
  id: string;
  status: ListingStatus;
  dealType: DealType;
  price: number;
  annualRent: number | null;
  cautionFee: number | null;
  serviceCharge: number;
  legalFee: number;
  availableFrom: string;
  property: {
    id: string;
    title: string;
    neighbourhood: string;
    lga: string;
    state: string;
    propertyType: string;
    photos: Array<{ url: string }>;
  };
}

export interface InspectionBooking {
  scheduledAt: string;
  notes: string | null;
  isConfirmed: boolean;
  isCompleted: boolean;
  proposedById: string | null;
}

export type InquiryAction =
  | "message"
  | "scheduleInspection"
  | "confirmInspection"
  | "completeInspection"
  | "makeOffer"
  | "withdrawOffer"
  | "acceptOffer"
  | "declineOffer"
  | "close";

export interface InquiryListItem {
  id: string;
  listingId: string;
  tenantId: string;
  landlordId: string;
  status: InquiryStatus;
  updatedAt: string;
  createdAt: string;
  offerExpiresAt: string | null;
  paymentDueAt: string | null;
  listing: ListingSummary;
  tenant: Person;
  landlord: Person;
  inspectionBooking: Pick<InspectionBooking, "scheduledAt" | "isConfirmed" | "isCompleted"> | null;
  lastMessage: { senderId: string; body: string; createdAt: string } | null;
  payment: { id: string; status: PaymentStatus } | null;
  unreadCount: number;
}

export interface Message {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface InquiryThread {
  id: string;
  listingId: string;
  tenantId: string;
  landlordId: string;
  status: InquiryStatus;
  createdAt: string;
  updatedAt: string;
  offerMadeAt: string | null;
  offerExpiresAt: string | null;
  offerNote: string | null;
  acceptedAt: string | null;
  paymentDueAt: string | null;
  closedReason: string | null;
  listing: ListingSummary;
  tenant: Person;
  landlord: Person;
  inspectionBooking: InspectionBooking | null;
  messages: Message[];
  viewerRole: "TENANT" | "LANDLORD";
  payment: { id: string; status: PaymentStatus; totalAmount: number } | null;
  tenancy: {
    id: string;
    tenantSignedAt: string | null;
    landlordSignedAt: string | null;
    handoverMarkedAt: string | null;
    moveInConfirmedAt: string | null;
    isHandoverConfirmed: boolean;
    cancelledAt: string | null;
  } | null;
  availableActions: InquiryAction[];
}

export interface Dispute {
  id: string;
  status: "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "REJECTED";
  reason: string;
  outcome: string | null;
  resolution?: string | null;
  createdAt: string;
}

export type TenancyAction = "sign" | "markHandover" | "confirmMoveIn" | "dispute" | "cancel";

export interface Tenancy {
  id: string;
  listingId: string;
  tenantId: string;
  landlordId: string;
  agreementText: string;
  tenantSignedAt: string | null;
  landlordSignedAt: string | null;
  tenancyStartDate: string | null;
  tenancyEndDate: string | null;
  handoverMarkedAt: string | null;
  moveInConfirmedAt: string | null;
  autoReleaseAt: string | null;
  isHandoverConfirmed: boolean;
  handoverConfirmedAt: string | null;
  releaseMethod: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  listing: {
    id: string;
    status: ListingStatus;
    annualRent: number;
    cautionFee: number;
    serviceCharge: number;
    minimumLeaseTerm: number;
    property: { title: string; address: string; neighbourhood: string; lga: string; state: string; propertyType: string; photos: Array<{ url: string }> };
  };
  tenant: Person & { email: string; phone: string | null };
  landlord: Person & { email: string; phone: string | null };
  payments: TenancyPayment[];
}

export interface TenancyPayment {
  id: string;
  status: PaymentStatus;
  totalAmount: number;
  platformFee: number;
  createdAt: string;
  escrowReleasedAt: string | null;
  releaseError: string | null;
  refundedAt: string | null;
  receipt: { receiptNumber: string } | null;
  disputes: Dispute[];
}

export interface TenancyDetail extends Tenancy {
  viewerRole: "TENANT" | "LANDLORD" | "ADMIN";
  payment: TenancyPayment | null;
  landlordSignDeadline: string | null;
  availableActions: TenancyAction[];
}

export interface Payment {
  id: string;
  status: PaymentStatus;
  annualRent: number;
  cautionFee: number;
  serviceCharge: number;
  legalFee: number;
  platformFee: number;
  agentFeeSaved: number;
  totalAmount: number;
  landlordPayout: number;
  createdAt: string;
  escrowReleasedAt: string | null;
  refundedAt: string | null;
  refundAmount: number | null;
  refundReason: string | null;
  releaseError: string | null;
  paystackReference: string | null;
  receipt: { receiptNumber: string; issuedAt: string } | null;
  tenancyAgreement: { id: string; tenantSignedAt: string | null; landlordSignedAt: string | null; isHandoverConfirmed: boolean; autoReleaseAt: string | null; cancelledAt: string | null } | null;
  disputes: Dispute[];
  tenant: { id: string; firstName: string; lastName: string };
  listing: { id: string; landlordId: string; property: { title: string; neighbourhood: string; state: string; photos: Array<{ url: string }> } };
}

export interface CheckoutSession {
  paymentId: string;
  authorizationUrl: string;
  reference: string;
  simulated: boolean;
  paymentDueAt: string | null;
  breakdown: MoveInCost;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { link?: string } | null;
  isRead: boolean;
  createdAt: string;
}

export interface Review {
  id: string;
  rating: number;
  title: string;
  body: string;
  isVerified: boolean;
  createdAt: string;
  reviewer: { firstName: string; lastName: string; avatarUrl: string | null };
}

export interface PublicLandlord extends Person {
  createdAt: string;
  landlordProfile: Pick<
    LandlordProfile,
    "businessName" | "bio" | "verificationStatus" | "averageRating" | "totalReviews" | "totalRentalsCompleted" | "listerType" | "cacNumber" | "professionalLicence" | "officeAddress"
  > | null;
  reviewsReceived: Review[];
  listings: Listing[];
}

export interface VerificationDocument {
  id: string;
  documentType: string;
  status: VerificationStatus;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface Bank {
  name: string;
  code: string;
}

// ── Marketplace (Stage B) ─────────────────────────────────────────────────

export type PaymentPurpose =
  | "RENT"
  | "LISTING_FEE"
  | "PROMOTION"
  | "AGENT_SUBSCRIPTION"
  | "DEVELOPER_SUBSCRIPTION"
  | "VERIFICATION_REPORT"
  | "RESERVATION_DEPOSIT";

export interface MarketplacePayment {
  id: string;
  purpose: PaymentPurpose;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED" | "CANCELLED";
  amount: number;
  currency: string;
  description: string;
  listingId: string | null;
  reference: string;
  paidAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  promotion: { plan: string; status: string; startsAt: string | null; endsAt: string | null } | null;
  verificationRequest?: { id: string; reference: string; package: VerificationPackage; status: VerificationRequestStatus } | null;
}

export interface MarketplaceCheckout {
  reference: string;
  authorizationUrl: string;
  simulated: boolean;
  amount: number;
  purpose: PaymentPurpose;
  description: string;
}

export interface MarketplacePricing {
  currency: string;
  listingFee: { amount: number; days: number; freeSaleListings: number; rentalListingFee: number };
  promotionPlans: Array<{ plan: string; days: number; price: number; label: string }>;
  featuredSlots: number;
  comingSoon: PaymentPurpose[];
}

// ── Verification (Stage C) ────────────────────────────────────────────────

export type VerificationPackage = "TITLE_SEARCH" | "SURVEY_CHECK" | "FULL_LAND_VERIFICATION";
export type VerificationRequestStatus = "AWAITING_PAYMENT" | "PAID" | "ASSIGNED" | "IN_PROGRESS" | "REPORT_SUBMITTED" | "COMPLETED" | "CANCELLED";
export type VerificationOutcome = "CLEAR" | "ISSUES_FOUND" | "UNABLE_TO_VERIFY";
export type FindingKind = "TITLE_DOCUMENT" | "REGISTRY_SEARCH" | "LAND_SURVEY" | "PHYSICAL_INSPECTION";
export type FindingResult = "CONFIRMED" | "PROBLEM" | "NOT_CHECKED";
export type PartnerKind = "LAWYER" | "SURVEYOR" | "INSPECTOR" | "REGISTRY_AGENT";

export interface VerificationFinding {
  kind: FindingKind;
  result: FindingResult;
  note: string;
  reference?: string;
}

export interface VerificationOptions {
  eligible: boolean;
  reason: string | null;
  isLister: boolean;
  disclaimer: string;
  packages: Array<{
    package: VerificationPackage;
    label: string;
    description: string;
    price: number;
    turnaroundDays: number;
    checks: Array<{ kind: FindingKind; label: string }>;
    underWay: { id: string; reference: string; status: VerificationRequestStatus } | null;
  }>;
}

export interface VerificationSummary {
  id: string;
  reference: string;
  package: VerificationPackage;
  status: VerificationRequestStatus;
  requesterIsLister: boolean;
  price: number | string;
  paidAt: string | null;
  assignedAt: string | null;
  dueAt: string | null;
  outcome: VerificationOutcome | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  submittedAt?: string | null;
  reviewNote?: string | null;
  listing: {
    id: string;
    dealType: DealType;
    status: ListingStatus;
    price: number | string | null;
    property: {
      id: string;
      title: string;
      propertyType: string;
      address: string;
      neighbourhood: string;
      lga: string;
      state: string;
      sizeInSqm: number | null;
      titleType: string | null;
      landDetails: { landUse: string; plots: number | string | null } | null;
    };
  };
  partner: { id: string; name: string; kind: PartnerKind; regulator: string } | null;
}

export interface VerificationDetail extends VerificationSummary {
  notes: string | null;
  disclaimer: string;
  report: {
    outcome: VerificationOutcome;
    summary: string;
    findings: VerificationFinding[];
    inspectedAt: string | null;
    completedAt: string;
    hasFile: boolean;
  } | null;
}

export interface PartnerRequestDetail extends VerificationSummary {
  notes: string | null;
  outcome: VerificationOutcome | null;
  summary: string | null;
  findings: VerificationFinding[] | null;
  inspectedAt: string | null;
  startedAt: string | null;
  hasFile: boolean;
  checks: Array<{ kind: FindingKind; label: string }>;
  landRecords: { automated: boolean; provider: string | null; guidance: string };
  property: VerificationSummary["listing"]["property"] & {
    titleReference: string | null;
    latitude: number | null;
    longitude: number | null;
    landlord: { firstName: string; lastName: string };
  };
}

export interface VerificationCheckout extends MarketplaceCheckout {
  verificationRequestId: string;
  verificationReference: string;
}

// ── Purchases (Stage D, research preview) ─────────────────────────────────

export type PurchaseFinancing = "CASH" | "MORTGAGE";
export type PurchasePlanKey = "RESERVE_AND_BALANCE" | "THREE_STAGES";
export type PurchaseOfferStatus = "SUBMITTED" | "COUNTERED" | "ACCEPTED" | "REJECTED" | "WITHDRAWN" | "EXPIRED";
export type PurchaseStatus = "AWAITING_RESERVATION" | "RESERVED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type PurchaseMilestoneStatus = "PENDING" | "FUNDED" | "RELEASE_REQUESTED" | "RELEASED" | "REFUNDED" | "CANCELLED";
export type MortgageStatus = "NOT_STARTED" | "PREQUALIFIED" | "SUBMITTED" | "APPROVED" | "DECLINED";

interface PurchaseParty {
  id: string;
  firstName: string;
  lastName: string;
}

interface PurchaseListing {
  id: string;
  status: ListingStatus;
  dealType: string;
  price: number | null;
  landlordId: string;
  property: { title: string; lga: string; state: string; propertyType: string };
}

export interface PurchaseOffer {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  amount: number;
  counterAmount: number | null;
  financing: PurchaseFinancing;
  message: string | null;
  status: PurchaseOfferStatus;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  listing: PurchaseListing;
  buyer: PurchaseParty;
  seller: PurchaseParty;
}

export interface PurchaseMilestone {
  id: string;
  sequence: number;
  kind: "RESERVATION_DEPOSIT" | "INSTALMENT" | "BALANCE";
  label: string;
  amount: number;
  dueAt: string;
  status: PurchaseMilestoneStatus;
  fundedAt: string | null;
  releaseRequestedAt: string | null;
  releasedAt: string | null;
  refundedAt: string | null;
}

export interface PurchaseTransaction {
  id: string;
  reference: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  agreedPrice: number;
  plan: PurchasePlanKey;
  financing: PurchaseFinancing;
  status: PurchaseStatus;
  escrowProvider: string;
  escrowAccountRef: string | null;
  trusteeProvider: string | null;
  trusteeRef: string | null;
  mortgageProvider: string | null;
  mortgageRef: string | null;
  mortgageStatus: MortgageStatus;
  reservationDueAt: string;
  reservedUntil: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  listing: PurchaseListing;
  buyer: PurchaseParty;
  seller: PurchaseParty;
  milestones: PurchaseMilestone[];
  offer: { id: string; amount: number; counterAmount: number | null; message: string | null };
}

export interface PurchaseDetail extends PurchaseTransaction {
  events: Array<{ type: string; provider: string; createdAt: string }>;
  simulated: boolean;
  disclaimer: string;
}

export interface MyPurchases {
  offers: PurchaseOffer[];
  transactions: PurchaseTransaction[];
  disclaimer: string;
}
