// Shared set-up for the integration tests, which run the real services against a real
// PostgreSQL database:
//
//   TEST_DATABASE_URL=postgresql://…/lettr_integration pnpm --filter @lettr/api test
//
// They are skipped when TEST_DATABASE_URL isn't set. Use a throwaway database with the
// migrations applied (`prisma migrate deploy`). Every record is created under a unique
// run tag and deleted afterwards, so the database can hold other data too.
//
// Call configureIntegrationEnv() at the top of a test file, before anything imports the
// app: the settings check runs once, when config/env.ts is first imported.

import type { PrismaClient } from "@prisma/client";

export const integrationUrl = process.env.TEST_DATABASE_URL;

export function configureIntegrationEnv() {
  if (!integrationUrl) return;
  Object.assign(process.env, {
    DATABASE_URL: integrationUrl,
    NODE_ENV: "test",
    DEMO_MODE: "false",
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? "integration-access-secret-at-least-32-characters",
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? "integration-refresh-secret-at-least-32-characters",
    // No external services: Paystack is simulated, email goes to the console, uploads stay local.
    PAYSTACK_SECRET_KEY: "",
    CLOUDINARY_CLOUD_NAME: "",
    CLOUDINARY_API_KEY: "",
    CLOUDINARY_API_SECRET: "",
    RESEND_API_KEY: "",
    SMTP_HOST: "",
    SMTP_USER: "",
    SMTP_PASS: "",
    REDIS_URL: "",
    SCHEDULER_ENABLED: "false",
  });
}

const DAY = 24 * 60 * 60 * 1000;

/** Builds and removes the records one test file needs, all tagged with the same run id. */
export class Fixtures {
  readonly tag = `itest${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  private counter = 0;

  constructor(private readonly prisma: PrismaClient) {}

  private next() {
    this.counter += 1;
    return `${this.tag}-${this.counter}`;
  }

  get emailDomain() {
    return `${this.tag}.itest.lettr`;
  }

  async user(role: "LANDLORD" | "TENANT" | "ADMIN" | "PARTNER", extra: { listerType?: "OWNER" | "AGENT" | "DEVELOPER"; partnerId?: string } = {}) {
    const id = this.next();
    return this.prisma.user.create({
      data: {
        id,
        email: `${id}@${this.emailDomain}`,
        passwordHash: "not-a-real-hash",
        role,
        firstName: role === "ADMIN" ? "Ada" : role === "LANDLORD" ? "Lola" : role === "PARTNER" ? "Pat" : "Tobi",
        partnerId: extra.partnerId,
        lastName: "Integration",
        isEmailVerified: true,
        ...(role === "LANDLORD" && {
          landlordProfile: { create: { verificationStatus: "VERIFIED", listerType: extra.listerType ?? "OWNER" } },
        }),
      },
    });
  }

  /** A listing with one photo. Sale listings get an authority declaration unless told otherwise. */
  async listing(
    landlordId: string,
    options: {
      dealType?: "RENT" | "SALE";
      status?: "DRAFT" | "ACTIVE" | "PENDING_REVIEW" | "ARCHIVED";
      land?: boolean;
      price?: number;
      publishedAt?: Date | null;
      expiresInDays?: number | null;
      address?: string;
      authority?: boolean;
    } = {},
  ) {
    const id = this.next();
    const dealType = options.dealType ?? "RENT";
    const price = options.price ?? (dealType === "RENT" ? 2_400_000 : 45_000_000);
    const now = Date.now();
    const property = await this.prisma.property.create({
      data: {
        id: `${id}-property`,
        landlordId,
        title: `${this.tag} ${options.land ? "plot" : "home"} ${this.counter}`,
        description: "A quiet property used by the integration tests. It has nothing unusual about it.",
        propertyType: options.land ? "LAND" : "THREE_BEDROOM",
        address: options.address ?? `${this.counter} ${this.tag} Close`,
        neighbourhood: "Lekki Phase 1",
        lga: "Eti-Osa",
        state: "Lagos",
        bedrooms: options.land ? 0 : 3,
        bathrooms: options.land ? 0 : 3,
        toilets: options.land ? 0 : 4,
        sizeInSqm: options.land ? 600 : 220,
        titleType: dealType === "SALE" ? "CERTIFICATE_OF_OCCUPANCY" : null,
        photos: { create: [{ url: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c", publicId: `itest/${id}`, isCover: true }] },
        ...(options.land && { landDetails: { create: { landUse: "RESIDENTIAL", plots: 1, isFenced: true, hasRoadAccess: true } } }),
      },
    });
    return this.prisma.listing.create({
      data: {
        id,
        propertyId: property.id,
        landlordId,
        dealType,
        price,
        ...(dealType === "RENT" ? { annualRent: price, cautionFee: price / 4 } : {}),
        availableFrom: new Date(now),
        status: options.status ?? "DRAFT",
        publishedAt: options.publishedAt === undefined ? (options.status === "ACTIVE" ? new Date(now) : null) : options.publishedAt,
        expiresAt: options.expiresInDays == null ? null : new Date(now + options.expiresInDays * DAY),
        authorityConfirmedAt: dealType === "SALE" && options.authority !== false ? new Date(now) : null,
      },
    });
  }

  /** A verification partner firm with one member who can sign in. */
  async partner(kind: "LAWYER" | "SURVEYOR" | "INSPECTOR" | "REGISTRY_AGENT", options: { states?: string[]; members?: number; isActive?: boolean } = {}) {
    const partner = await this.prisma.verificationPartner.create({
      data: {
        name: `${this.tag} ${kind.toLowerCase()} firm ${this.next()}`,
        kind,
        licenceNumber: "TEST-0001",
        regulator: kind === "SURVEYOR" ? "SURCON" : "NBA",
        states: options.states ?? ["Lagos"],
        contactEmail: `firm@${this.emailDomain}`,
        isActive: options.isActive ?? true,
      },
    });
    const members = [];
    for (let i = 0; i < (options.members ?? 1); i += 1) members.push(await this.user("PARTNER", { partnerId: partner.id }));
    return { partner, members };
  }

  /** Deletes everything created under this run's tag, children first. */
  async cleanup() {
    const users = await this.prisma.user.findMany({ where: { email: { endsWith: `@${this.emailDomain}` } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    if (!userIds.length) return;
    const listings = await this.prisma.listing.findMany({ where: { landlordId: { in: userIds } }, select: { id: true, propertyId: true } });
    const listingIds = listings.map((l) => l.id);
    const propertyIds = listings.map((l) => l.propertyId);
    await this.prisma.purchaseTransaction.deleteMany({ where: { OR: [{ listingId: { in: listingIds } }, { buyerId: { in: userIds } }] } });
    await this.prisma.purchaseOffer.deleteMany({ where: { OR: [{ listingId: { in: listingIds } }, { buyerId: { in: userIds } }] } });
    await this.prisma.verificationCheck.deleteMany({ where: { request: { OR: [{ listingId: { in: listingIds } }, { requestedById: { in: userIds } }] } } });
    await this.prisma.verificationRequest.deleteMany({ where: { OR: [{ listingId: { in: listingIds } }, { requestedById: { in: userIds } }] } });
    await this.prisma.listingReport.deleteMany({ where: { OR: [{ listingId: { in: listingIds } }, { reporterId: { in: userIds } }] } });
    await this.prisma.promotion.deleteMany({ where: { OR: [{ listingId: { in: listingIds } }, { purchasedById: { in: userIds } }] } });
    await this.prisma.marketplacePayment.deleteMany({ where: { userId: { in: userIds } } });
    await this.prisma.verificationCheck.deleteMany({ where: { OR: [{ propertyId: { in: propertyIds } }, { userId: { in: userIds } }] } });
    await this.prisma.inquiry.deleteMany({ where: { listingId: { in: listingIds } } });
    await this.prisma.adminAction.deleteMany({ where: { adminId: { in: userIds } } });
    await this.prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    await this.prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await this.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await this.prisma.verificationPartner.deleteMany({ where: { name: { startsWith: `${this.tag} ` } } });
  }
}
