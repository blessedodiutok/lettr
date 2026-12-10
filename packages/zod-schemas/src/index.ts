// File: packages/zod-schemas/src/index.ts
// Zod 4 validation schemas for every API request.
// Used by the API (middleware/validate.ts) and by web and mobile forms.

import {
  AmenityType,
  DealType,
  LandTerrain,
  LandUse,
  ListerType,
  NIGERIAN_STATES,
  FindingResult,
  PartnerKind,
  PaymentPurpose,
  PromotionPlan,
  PropertyType,
  ReportReason,
  TitleType,
  VerificationKind,
  VerificationOutcome,
  VerificationPackage,
  VerificationRequestStatus,
} from '@lettr/types';
import { MARKETPLACE_RULES } from '@lettr/utils';
import { z } from 'zod';

// ─────────────────────────────────────────────
// REUSABLE FIELD VALIDATORS
// ─────────────────────────────────────────────

const NigerianPhone = z
  .string()
  .trim()
  .regex(/^(\+234|0)(7|8|9)(0|1)\d{8}$/, 'Enter a valid Nigerian phone number, e.g. 08012345678')
  .optional();

const NairaAmount = z
  .number({ message: 'Must be a number' })
  .positive('Must be greater than zero')
  .finite('Must be a finite number');

const CuidId = z.string().min(1, 'ID is required');

export const NigerianStateSchema = z.enum(NIGERIAN_STATES, { message: 'Choose a state' });

export const PasswordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Use at most 72 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const Email = z.string().trim().toLowerCase().email('Enter a valid email address');

/** Query-string integer with bounds, e.g. ?page=2 */
const queryInt = (fallback: number, max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .regex(/^\d+$/, 'Must be a whole number')
    .transform(Number)
    .pipe(z.number().int().min(0).max(max))
    .optional()
    .transform((value) => value ?? fallback);

/** Optional query-string integer — absent stays undefined. */
const queryIntOptional = (max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .regex(/^\d+$/, 'Must be a whole number')
    .transform(Number)
    .pipe(z.number().int().min(0).max(max))
    .optional();

const queryBool = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export const PaginationQuerySchema = z.object({
  page: queryInt(1).transform((v) => Math.max(1, v)),
  limit: queryInt(20, 50).transform((v) => Math.max(1, v)),
});

// ─────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────

export const SignupSchema = z.object({
  email: Email,
  password: PasswordSchema,
  firstName: z.string().trim().min(2, 'Enter at least 2 characters').max(50),
  lastName: z.string().trim().min(2, 'Enter at least 2 characters').max(50),
  role: z.enum(['LANDLORD', 'TENANT'], { message: 'Choose whether you are renting or letting' }),
  phone: NigerianPhone.or(z.literal('').transform(() => undefined)),
  /** For LANDLORD accounts: an individual owner, an agent or a developer. */
  listerType: z.enum(ListerType).optional(),
  businessName: z.string().trim().max(100).optional(),
});
export type SignupInput = z.infer<typeof SignupSchema>;

export const LoginSchema = z.object({
  email: Email,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const VerifyOtpSchema = z.object({
  userId: CuidId,
  otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type VerifyOtpInput = z.infer<typeof VerifyOtpSchema>;

export const ResendOtpSchema = z.object({ userId: CuidId });

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export const ForgotPasswordSchema = z.object({ email: Email });

export const ResetPasswordSchema = z.object({
  token: z.string().min(20, 'This reset link is invalid'),
  password: PasswordSchema,
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: PasswordSchema,
});

export const FcmTokenSchema = z.object({
  token: z.string().min(1, 'A device token is required'),
});

// ─────────────────────────────────────────────
// LISTINGS
// ─────────────────────────────────────────────

export const PropertyTypeSchema = z.enum(PropertyType);
export const AmenityTypeSchema = z.enum(AmenityType);

const PropertySchema = z.object({
  title: z.string().trim().min(10, 'Use at least 10 characters').max(120, 'Use at most 120 characters'),
  description: z.string().trim().min(50, 'Describe the home in at least 50 characters').max(2000),
  propertyType: PropertyTypeSchema,
  address: z.string().trim().min(5, 'Enter the street address'),
  neighbourhood: z.string().trim().min(2, 'Enter the neighbourhood'),
  lga: z.string().trim().min(2, 'Enter the local government area'),
  state: NigerianStateSchema,
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  // Homes need bathrooms and toilets (checked below); land has none.
  bedrooms: z.number().int().min(0).max(20).default(0),
  bathrooms: z.number().int().min(0).max(20).default(0),
  toilets: z.number().int().min(0).max(20).default(0),
  parkingSpaces: z.number().int().min(0).max(20).default(0),
  sizeInSqm: z.number().positive().optional(),
  isFurnished: z.boolean().default(false),
  isServiced: z.boolean().default(false),
  isNewBuild: z.boolean().default(false),
  yearBuilt: z.number().int().min(1900).max(new Date().getFullYear()).optional(),
  amenities: z
    .array(z.object({ type: AmenityTypeSchema, notes: z.string().max(120).optional() }))
    .max(40)
    .optional(),
  titleType: z.enum(TitleType).optional(),
  /** Private: the document or survey plan number, seen only by the lister and admins. */
  titleReference: z.string().trim().max(80).optional(),
  landDetails: z
    .object({
      landUse: z.enum(LandUse, { message: 'Choose what the land can be used for' }),
      plots: z.number().positive().max(10000).optional(),
      terrain: z.enum(LandTerrain).optional(),
      isFenced: z.boolean().default(false),
      hasRoadAccess: z.boolean().default(false),
    })
    .optional(),
});

const ListingTermsSchema = z.object({
  dealType: z.enum(DealType).default(DealType.RENT),
  /** Asking price for SALE. For RENT the price is the annual rent. */
  price: NairaAmount.optional(),
  isPriceNegotiable: z.boolean().default(false),
  /** The lister confirms they own the property or may market it. Required for SALE. */
  authorityConfirmed: z.boolean().optional(),
  annualRent: NairaAmount.min(100000, 'Annual rent must be at least ₦100,000').optional(),
  cautionFee: z.number().min(0, 'Must be zero or more').optional(),
  serviceCharge: z.number().min(0).default(0),
  legalFee: z.number().min(0).default(0),
  availableFrom: z.string().datetime({ message: 'Choose the date the home is available' }).optional(),
  minimumLeaseTerm: z.number().int().min(1).max(36).default(12),
  maximumOccupants: z.number().int().positive().optional(),
  petsAllowed: z.boolean().default(false),
  smokingAllowed: z.boolean().default(false),
  additionalRequirements: z.string().max(500).optional(),
  requiresEmployment: z.boolean().default(false),
  requiresGuarantor: z.boolean().default(false),
});

type ListingIssue = { path: (string | number)[]; message: string };

/** Rules that depend on the deal and property type. Shared by create and the web form. */
export function listingIssues(property: Partial<z.infer<typeof PropertySchema>>, listing: Partial<z.infer<typeof ListingTermsSchema>>): ListingIssue[] {
  const issues: ListingIssue[] = [];
  const isLand = property.propertyType === PropertyType.LAND;
  const dealType = listing.dealType ?? DealType.RENT;

  if (dealType === DealType.RENT) {
    if (isLand) issues.push({ path: ['property', 'propertyType'], message: 'Land can only be listed for sale for now' });
    if (listing.annualRent === undefined) issues.push({ path: ['listing', 'annualRent'], message: 'Enter the annual rent' });
    if (listing.cautionFee === undefined) issues.push({ path: ['listing', 'cautionFee'], message: 'Enter the caution fee, or 0' });
    if (!listing.availableFrom) issues.push({ path: ['listing', 'availableFrom'], message: 'Choose the date the home is available' });
  } else {
    if (listing.price === undefined) issues.push({ path: ['listing', 'price'], message: 'Enter the asking price' });
    else if (listing.price < MARKETPLACE_RULES.minSalePrice) {
      issues.push({ path: ['listing', 'price'], message: `Asking price must be at least ₦${MARKETPLACE_RULES.minSalePrice.toLocaleString('en-NG')}` });
    }
    if (listing.authorityConfirmed !== true) {
      issues.push({ path: ['listing', 'authorityConfirmed'], message: 'Confirm you own this property or are authorised to sell it' });
    }
  }

  if (isLand) {
    if (!property.landDetails) issues.push({ path: ['property', 'landDetails', 'landUse'], message: 'Choose what the land can be used for' });
    if (!property.sizeInSqm || property.sizeInSqm < MARKETPLACE_RULES.minLandSizeSqm) {
      issues.push({ path: ['property', 'sizeInSqm'], message: `Enter the land size, at least ${MARKETPLACE_RULES.minLandSizeSqm} square metres` });
    }
  } else if (property.propertyType) {
    if (!property.bathrooms) issues.push({ path: ['property', 'bathrooms'], message: 'Enter at least 1 bathroom' });
    if (!property.toilets) issues.push({ path: ['property', 'toilets'], message: 'Enter at least 1 toilet' });
  }
  return issues;
}

export const CreateListingSchema = z
  .object({
    property: PropertySchema,
    listing: ListingTermsSchema,
  })
  .superRefine((value, ctx) => {
    for (const issue of listingIssues(value.property, value.listing)) ctx.addIssue({ code: 'custom', ...issue });
  });
export type CreateListingInput = z.infer<typeof CreateListingSchema>;

/** The deal type is fixed once a listing exists; the rest can change. */
export const UpdateListingSchema = z.object({
  property: PropertySchema.partial().optional(),
  listing: ListingTermsSchema.omit({ dealType: true }).partial().optional(),
});
export type UpdateListingInput = z.infer<typeof UpdateListingSchema>;

export const ListingSearchSchema = z.object({
  /** Defaults to RENT so clients that predate sales only ever see rentals. */
  dealType: z.enum(DealType).default(DealType.RENT),
  category: z.enum(['homes', 'land']).optional(),
  minPrice: queryIntOptional(),
  maxPrice: queryIntOptional(),
  minSize: queryIntOptional(),
  maxSize: queryIntOptional(),
  titleType: z.enum(TitleType).optional(),
  landUse: z.enum(LandUse).optional(),
  listerType: z.enum(ListerType).optional(),
  verifiedOnly: queryBool,
  q: z.string().trim().max(80).optional(),
  state: z.string().max(40).optional(),
  lga: z.string().max(60).optional(),
  neighbourhood: z.string().max(60).optional(),
  propertyType: PropertyTypeSchema.optional(),
  minRent: queryIntOptional(),
  maxRent: queryIntOptional(),
  /** Minimum number of bedrooms. */
  bedrooms: queryIntOptional(20),
  isFurnished: queryBool,
  isServiced: queryBool,
  page: queryInt(1).transform((v) => Math.max(1, v)),
  limit: queryInt(20, 50).transform((v) => Math.max(1, v)),
  sortBy: z.enum(['popular', 'price_asc', 'price_desc', 'newest']).default('newest'),
});
export type ListingSearchInput = z.infer<typeof ListingSearchSchema>;

export const ReorderPhotosSchema = z.object({
  photoIds: z.array(CuidId).min(1).max(12),
});

// ─────────────────────────────────────────────
// INQUIRIES, INSPECTIONS AND OFFERS
// ─────────────────────────────────────────────

export const CreateInquirySchema = z.object({
  listingId: CuidId,
  message: z.string().trim().min(20, 'Write at least 20 characters so the landlord knows who you are').max(1000),
});
export type CreateInquiryInput = z.infer<typeof CreateInquirySchema>;

export const SendMessageSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(1000, 'Keep messages under 1000 characters'),
});
export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const ScheduleInspectionSchema = z.object({
  scheduledAt: z
    .string()
    .datetime({ message: 'Choose a date and time' })
    .refine((val) => new Date(val) > new Date(), 'Choose a time in the future'),
  notes: z.string().max(500).optional(),
});
export type ScheduleInspectionInput = z.infer<typeof ScheduleInspectionSchema>;

export const MakeOfferSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const CloseInquirySchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

// ─────────────────────────────────────────────
// TENANCY
// ─────────────────────────────────────────────

export const CancelTenancySchema = z.object({
  reason: z.string().trim().min(10, 'Tell us briefly why').max(500),
});

// ─────────────────────────────────────────────
// PAYMENTS
// ─────────────────────────────────────────────

export const InitiatePaymentSchema = z.object({
  listingId: CuidId,
});
export type InitiatePaymentInput = z.infer<typeof InitiatePaymentSchema>;

export const RefundPaymentSchema = z.object({
  amount: z.number().positive().optional(),
  reason: z.string().trim().min(10).max(500),
});

export const CreateDisputeSchema = z.object({
  reason: z.string().trim().min(20, 'Describe the problem in at least 20 characters').max(1000),
});

export const ResolveDisputeSchema = z.object({
  status: z.enum(['RESOLVED', 'REJECTED']),
  outcome: z.enum(['REFUND_TENANT', 'RELEASE_TO_LANDLORD', 'NO_ACTION']).default('NO_ACTION'),
  resolution: z.string().trim().min(10).max(1000),
});

// ─────────────────────────────────────────────
// REVIEWS
// ─────────────────────────────────────────────

export const CreateReviewSchema = z.object({
  listingId: CuidId.optional(),
  revieweeId: CuidId,
  rating: z.number().int().min(1, 'Choose a rating').max(5),
  title: z.string().trim().min(5, 'Use at least 5 characters').max(100),
  body: z.string().trim().min(20, 'Write at least 20 characters').max(1000),
});
export type CreateReviewInput = z.infer<typeof CreateReviewSchema>;

// ─────────────────────────────────────────────
// USERS AND PROFILES
// ─────────────────────────────────────────────

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(2).max(50).optional(),
  lastName: z.string().trim().min(2).max(50).optional(),
  phone: NigerianPhone,
  tenantProfile: z
    .object({
      occupation: optionalText(100),
      employerName: optionalText(100),
      monthlyIncome: z.number().positive().optional(),
      numberOfOccupants: z.number().int().positive().max(20).optional(),
      hasPets: z.boolean().optional(),
      petDescription: optionalText(200),
      smokingHousehold: z.boolean().optional(),
      previousAddress: optionalText(200),
      reasonForMoving: optionalText(500),
      nextOfKinName: optionalText(100),
      nextOfKinPhone: NigerianPhone,
      nextOfKinRelation: optionalText(50),
    })
    .optional(),
  landlordProfile: z
    .object({
      businessName: optionalText(100),
      bio: optionalText(500),
      listerType: z.enum(ListerType).optional(),
      cacNumber: optionalText(30),
      professionalLicence: optionalText(60),
      officeAddress: optionalText(200),
    })
    .optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const BankAccountSchema = z.object({
  bankCode: z.string().trim().min(3, 'Choose your bank').max(10),
  accountNumber: z.string().regex(/^\d{10}$/, 'Account numbers have 10 digits'),
});

export const UploadVerificationDocumentSchema = z.object({
  documentType: z.enum(['NIN', 'PASSPORT', 'DRIVERS_LICENSE', 'CAC_CERT', 'UTILITY_BILL']),
  documentNumber: z.string().trim().min(5).max(50).optional(),
});
export type UploadVerificationDocumentInput = z.infer<typeof UploadVerificationDocumentSchema>;

// ─────────────────────────────────────────────
// ADMIN
// ─────────────────────────────────────────────

export const AdminListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.string().max(40).optional(),
  page: queryInt(1).transform((v) => Math.max(1, v)),
  limit: queryInt(25, 100).transform((v) => Math.max(1, v)),
});

export const ReviewVerificationSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: z.string().trim().min(10).max(500).optional(),
  })
  .refine((value) => value.status !== 'REJECTED' || Boolean(value.rejectionReason), {
    message: 'A rejection reason is required',
    path: ['rejectionReason'],
  });

export const ModerateListingSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
  reason: z.string().trim().min(10).max(500),
});

export const ModerateUserSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().min(10).max(500),
});

// ─────────────────────────────────────────────
// MARKETPLACE (Stage B)
// ─────────────────────────────────────────────

export const ReportListingSchema = z.object({
  reason: z.enum(ReportReason, { message: 'Choose a reason' }),
  details: z.string().trim().max(1000).optional(),
});
export type ReportListingInput = z.infer<typeof ReportListingSchema>;

export const InitiateMarketplacePaymentSchema = z
  .object({
    purpose: z.enum(PaymentPurpose),
    listingId: CuidId,
    plan: z.enum(PromotionPlan).optional(),
  })
  .refine((value) => value.purpose !== PaymentPurpose.PROMOTION || Boolean(value.plan), {
    message: 'Choose a promotion plan',
    path: ['plan'],
  });
export type InitiateMarketplacePaymentInput = z.infer<typeof InitiateMarketplacePaymentSchema>;

export const ResolveReportSchema = z.object({
  action: z.enum(['DISMISS', 'SUSPEND_LISTING']),
  resolution: z.string().trim().min(10).max(500),
});

/** Admin records a refund made by hand in Paystack after the automatic one failed. */
export const MarkRefundedSchema = z.object({
  note: z.string().trim().min(5).max(500),
});

export const AdminListingQuerySchema = AdminListQuerySchema.extend({
  dealType: z.enum(DealType).optional(),
  flagged: queryBool,
});

export const VerificationCheckSchema = z
  .object({
    propertyId: CuidId.optional(),
    userId: CuidId.optional(),
    kind: z.enum(VerificationKind),
    status: z.enum(['REQUESTED', 'IN_PROGRESS', 'PASSED', 'FAILED']).default('REQUESTED'),
    summary: z.string().trim().max(300).optional(),
  })
  .refine((value) => Boolean(value.propertyId) !== Boolean(value.userId), {
    message: 'A check is about one property or one user',
    path: ['propertyId'],
  });

export const UpdateVerificationCheckSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'PASSED', 'FAILED', 'CANCELLED']),
  summary: z.string().trim().max(300).optional(),
});

// ─────────────────────────────────────────────
// VERIFICATION REQUESTS AND PARTNERS (Stage C)
// ─────────────────────────────────────────────

/** A buyer or the lister orders a paid verification of a sale or land listing. */
export const CreateVerificationRequestSchema = z.object({
  listingId: CuidId,
  package: z.enum(VerificationPackage, { message: 'Choose a verification package' }),
  /** Anything the partner should know: a survey plan number, the seller's name on the deed. */
  notes: z.string().trim().max(1000).optional(),
});
export type CreateVerificationRequestInput = z.infer<typeof CreateVerificationRequestSchema>;

export const VerificationRequestQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(VerificationRequestStatus).optional(),
});

const FindingSchema = z.object({
  kind: z.enum(['TITLE_DOCUMENT', 'REGISTRY_SEARCH', 'LAND_SURVEY', 'PHYSICAL_INSPECTION']),
  result: z.enum(FindingResult),
  note: z.string().trim().min(5, 'Say what was found').max(2000),
  /** A registry search number, survey plan number or similar, for the record. */
  reference: z.string().trim().max(120).optional(),
});
export type VerificationFindingInput = z.infer<typeof FindingSchema>;

/** A partner's report. One finding for each check in the package. */
export const SubmitVerificationReportSchema = z.object({
  outcome: z.enum(VerificationOutcome),
  summary: z.string().trim().min(10, 'Write a one-line summary').max(300),
  findings: z.array(FindingSchema).min(1).max(8),
  inspectedAt: z.coerce.date().optional(),
});
export type SubmitVerificationReportInput = z.infer<typeof SubmitVerificationReportSchema>;

export const AssignVerificationSchema = z.object({ partnerId: CuidId });

export const ReviewVerificationReportSchema = z.object({
  decision: z.enum(['APPROVE', 'RETURN']),
  note: z.string().trim().max(1000).optional(),
}).refine((value) => value.decision === 'APPROVE' || (value.note?.length ?? 0) >= 10, {
  message: 'Tell the partner what to fix',
  path: ['note'],
});

export const CancelVerificationSchema = z.object({
  reason: z.string().trim().min(10).max(500),
});

export const CreatePartnerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(PartnerKind),
  licenceNumber: z.string().trim().min(3).max(60),
  regulator: z.string().trim().min(2).max(80),
  states: z.array(NigerianStateSchema).min(1, 'Choose at least one state'),
  contactEmail: Email,
  contactPhone: NigerianPhone.optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type CreatePartnerInput = z.infer<typeof CreatePartnerSchema>;

export const UpdatePartnerSchema = CreatePartnerSchema.partial().extend({
  isActive: z.boolean().optional(),
});

/** Creates a sign-in for someone at a partner firm. They set their own password by email. */
export const AddPartnerMemberSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: Email,
});

// ─────────────────────────────────────────────
// PURCHASE WORKFLOWS (Stage D, research only)
// ─────────────────────────────────────────────

export const CreatePurchaseOfferSchema = z.object({
  listingId: CuidId,
  amount: NairaAmount,
  financing: z.enum(['CASH', 'MORTGAGE']).default('CASH'),
  message: z.string().trim().max(1000).optional(),
});

export const RespondPurchaseOfferSchema = z
  .object({
    action: z.enum(['ACCEPT', 'REJECT', 'COUNTER', 'WITHDRAW']),
    counterAmount: NairaAmount.optional(),
    plan: z.enum(['RESERVE_AND_BALANCE', 'THREE_STAGES']).optional(),
  })
  .refine((value) => value.action !== 'COUNTER' || Boolean(value.counterAmount), { message: 'Enter your counter-offer', path: ['counterAmount'] });

export const CancelPurchaseSchema = z.object({ reason: z.string().trim().min(10).max(500) });

export const PurchaseQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(['AWAITING_RESERVATION', 'RESERVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
});
