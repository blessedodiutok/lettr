// Realistic Nigerian sample data: 2 landlords, an agent, a developer, 3 tenants,
// an admin, 10 rentals and 4 sales (2 homes, 2 plots of land) across Lagos,
// Abuja and Port Harcourt. Used by the development seed and the demo.
// Licence and registration numbers below are made up and marked as samples.
// IDs are fixed so links to a listing keep working after the demo resets.
//
// ⚠ Deletes everything first. Callers must check that this is allowed.

import {
  AmenityType,
  ListingStatus,
  type PrismaClient,
  PropertyType,
  UserRole,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEMO_DOCUMENT_ID, sampleLandPhotosFor, samplePhotosFor } from "./samplePhotos.js";

export const SAMPLE_PASSWORD = "Lettr@2024!";

export const SAMPLE_IDS = {
  admin: "demo-admin",
  emeka: "demo-landlord-emeka",
  amaka: "demo-landlord-amaka",
  tunde: "demo-tenant-tunde",
  ngozi: "demo-tenant-ngozi",
  chidi: "demo-tenant-chidi",
  bisi: "demo-agent-bisi",
  zuma: "demo-developer-zuma",
  partner: "demo-partner-folake",
} as const;

/** Number of sample rentals; sale and land listings follow them. */
export const SAMPLE_RENTAL_COUNT = 10;

/** Stable ID for sample listing `index` (zero-based). */
export const sampleListingId = (index: number) => `demo-listing-${String(index + 1).padStart(2, "0")}`;

export async function seedSampleData(prisma: PrismaClient) {
  console.info("🌱 Starting Lettr database seed (this deletes ALL existing data)...");

  // Every other table depends on users, so this one statement empties them all at once.
  // Partner firms are the one table users point at rather than the other way round.
  await prisma.$executeRaw`TRUNCATE TABLE "users", "verification_partners" CASCADE`;

  const defaultPassword = await bcrypt.hash(SAMPLE_PASSWORD, 12);

  await prisma.user.create({
    data: {
      id: SAMPLE_IDS.admin,
      email: "admin@lettr-test.com",
      passwordHash: defaultPassword,
      role: UserRole.ADMIN,
      firstName: "Lettr",
      lastName: "Admin",
      isEmailVerified: true,
    },
  });

  // ── Create Landlords ──────────────────────────────────────────────────────

  const landlord1 = await prisma.user.create({
    data: {
      id: SAMPLE_IDS.emeka,
      email: "emeka@lettr-test.com",
      phone: "+2348012345678",
      passwordHash: defaultPassword,
      role: UserRole.LANDLORD,
      firstName: "Emeka",
      lastName: "Okonkwo",
      isEmailVerified: true,
      isPhoneVerified: true,
      landlordProfile: {
        create: {
          bio: "Property developer based in Lagos with 12 years of experience managing residential properties across Lekki and Victoria Island.",
          verificationStatus: "VERIFIED",
          verifiedAt: new Date("2024-01-15"),
          totalListings: 6,
          totalRentalsCompleted: 18,
          averageRating: 4.8,
          totalReviews: 14,
          bankAccountName: "EMEKA OKONKWO",
          bankAccountNumber: "0123456789",
          bankCode: "044", // Access Bank
          bankName: "Access Bank",
          bankAccountVerifiedAt: new Date("2024-01-15"),
        },
      },
    },
  });
  console.info("✅ Created landlord: Emeka Okonkwo (emeka@lettr-test.com)");

  const landlord2 = await prisma.user.create({
    data: {
      id: SAMPLE_IDS.amaka,
      email: "amaka@lettr-test.com",
      phone: "+2348087654321",
      passwordHash: defaultPassword,
      role: UserRole.LANDLORD,
      firstName: "Amaka",
      lastName: "Eze",
      isEmailVerified: true,
      isPhoneVerified: true,
      landlordProfile: {
        create: {
          bio: "Retired civil servant turned property investor. I own flats in Abuja and Port Harcourt. I believe tenants deserve transparency and respect.",
          verificationStatus: "VERIFIED",
          verifiedAt: new Date("2024-02-03"),
          totalListings: 4,
          totalRentalsCompleted: 9,
          averageRating: 4.6,
          totalReviews: 8,
          bankAccountName: "AMAKA EZE",
          bankAccountNumber: "9876543210",
          bankCode: "058", // GTBank
          bankName: "Access Bank",
          bankAccountVerifiedAt: new Date("2024-01-15"),
        },
      },
    },
  });
  console.info("✅ Created landlord: Amaka Eze (amaka@lettr-test.com)");

  // ── Create Tenants ────────────────────────────────────────────────────────

  const tenant1 = await prisma.user.create({
    data: {
      id: SAMPLE_IDS.tunde,
      email: "tunde@lettr-test.com",
      phone: "+2348055512345",
      passwordHash: defaultPassword,
      role: UserRole.TENANT,
      firstName: "Tunde",
      lastName: "Bakare",
      isEmailVerified: true,
      tenantProfile: {
        create: {
          occupation: "Software Engineer",
          employerName: "Paystack",
          monthlyIncome: 850000,
          numberOfOccupants: 1,
          hasPets: false,
          smokingHousehold: false,
          previousAddress: "14 Admiralty Way, Lekki Phase 1, Lagos",
          reasonForMoving: "Relocating closer to work in VI",
          nextOfKinName: "Mrs Folake Bakare",
          nextOfKinPhone: "+2348011122233",
          nextOfKinRelation: "Mother",
        },
      },
    },
  });
  console.info("✅ Created tenant: Tunde Bakare (tunde@lettr-test.com)");

  const tenant2 = await prisma.user.create({
    data: {
      id: SAMPLE_IDS.ngozi,
      email: "ngozi@lettr-test.com",
      phone: "+2348066678901",
      passwordHash: defaultPassword,
      role: UserRole.TENANT,
      firstName: "Ngozi",
      lastName: "Adeyemi",
      isEmailVerified: true,
      tenantProfile: {
        create: {
          occupation: "Medical Doctor",
          employerName: "Lagos University Teaching Hospital",
          monthlyIncome: 1200000,
          numberOfOccupants: 3,
          hasPets: false,
          smokingHousehold: false,
          previousAddress: "7 Bode Thomas Street, Surulere, Lagos",
          reasonForMoving: "Upgrading to a larger flat for my family",
          nextOfKinName: "Dr Chukwuemeka Adeyemi",
          nextOfKinPhone: "+2348022233344",
          nextOfKinRelation: "Spouse",
        },
      },
    },
  });
  console.info("✅ Created tenant: Ngozi Adeyemi (ngozi@lettr-test.com)");

  await prisma.user.create({
    data: {
      id: SAMPLE_IDS.chidi,
      email: "chidi@lettr-test.com",
      phone: "+2348077789012",
      passwordHash: defaultPassword,
      role: UserRole.TENANT,
      firstName: "Chidi",
      lastName: "Nwosu",
      isEmailVerified: true,
      tenantProfile: {
        create: {
          occupation: "Investment Banker",
          employerName: "Stanbic IBTC",
          monthlyIncome: 2500000,
          numberOfOccupants: 2,
          hasPets: true,
          petDescription: "One small dog (Bichon Frise)",
          smokingHousehold: false,
          previousAddress: "22 Bourdillon Road, Ikoyi, Lagos",
          reasonForMoving: "Relocating to Abuja for new role",
          nextOfKinName: "Mrs Obiageli Nwosu",
          nextOfKinPhone: "+2348033344455",
          nextOfKinRelation: "Mother",
        },
      },
    },
  });
  console.info("✅ Created tenant: Chidi Nwosu (chidi@lettr-test.com)");

  // ── Create Properties and Listings ───────────────────────────────────────

  type ListingData = {
    landlordId: string;
    title: string;
    description: string;
    propertyType: PropertyType;
    address: string;
    neighbourhood: string;
    lga: string;
    state: string;
    latitude: number;
    longitude: number;
    bedrooms: number;
    bathrooms: number;
    toilets: number;
    parkingSpaces: number;
    sizeInSqm: number;
    isFurnished: boolean;
    isServiced: boolean;
    isNewBuild: boolean;
    amenities: AmenityType[];
    annualRent: number;
    cautionFee: number;
    serviceCharge: number;
  };

  const listingsData: ListingData[] = [
    // ── Lagos listings (Landlord 1 — Emeka) ──
    {
      landlordId: landlord1.id,
      title: "Spacious 3-Bedroom Flat in Lekki Phase 1",
      description:
        "A beautifully finished 3-bedroom flat in the heart of Lekki Phase 1. The property features an open-plan living and dining area, a modern kitchen with fitted cabinets, and a large master bedroom with en-suite bathroom. The estate has 24/7 security, CCTV, and a well-maintained garden. Walking distance to Lekki Conservation Centre and major supermarkets.",
      propertyType: PropertyType.THREE_BEDROOM,
      address: "15B Admiralty Way, Lekki Phase 1",
      neighbourhood: "Lekki Phase 1",
      lga: "Eti-Osa",
      state: "Lagos",
      latitude: 6.4281,
      longitude: 3.4219,
      bedrooms: 3,
      bathrooms: 3,
      toilets: 4,
      parkingSpaces: 2,
      sizeInSqm: 185,
      isFurnished: false,
      isServiced: true,
      isNewBuild: false,
      amenities: [
        AmenityType.CONSTANT_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.SECURITY_GUARD,
        AmenityType.CCTV,
        AmenityType.GATED_ESTATE,
        AmenityType.PARKING_SPACE,
        AmenityType.INTERNET_FIBRE,
        AmenityType.CEILING_FAN,
        AmenityType.BALCONY,
      ],
      annualRent: 4500000,
      cautionFee: 4500000,
      serviceCharge: 360000,
    },
    {
      landlordId: landlord1.id,
      title: "Modern 2-Bedroom Flat in Ikeja GRA",
      description:
        "A tastefully finished 2-bedroom flat in the prestigious Ikeja GRA. The property is in a quiet, secure estate with 24-hour power supply from a dedicated transformer. The kitchen is newly tiled with modern fittings. Both bedrooms have built-in wardrobes. There is ample parking and a communal garden.",
      propertyType: PropertyType.TWO_BEDROOM,
      address: "8 Mobolaji Bank-Anthony Way, Ikeja GRA",
      neighbourhood: "Ikeja GRA",
      lga: "Ikeja",
      state: "Lagos",
      latitude: 6.5833,
      longitude: 3.3333,
      bedrooms: 2,
      bathrooms: 2,
      toilets: 3,
      parkingSpaces: 1,
      sizeInSqm: 120,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.CONSTANT_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.BOREHOLE,
        AmenityType.SECURITY_GUARD,
        AmenityType.GATED_ESTATE,
        AmenityType.PARKING_SPACE,
        AmenityType.CEILING_FAN,
      ],
      annualRent: 2800000,
      cautionFee: 2800000,
      serviceCharge: 0,
    },
    {
      landlordId: landlord1.id,
      title: "Self-Contained Studio in Yaba",
      description:
        "A clean, well-ventilated self-contained studio apartment in the heart of Yaba — perfect for a young professional or student. The unit has a private bathroom, a kitchenette area, and a large wardrobe. Located minutes from University of Lagos, UNILAG bus stop, and major tech hubs.",
      propertyType: PropertyType.SELF_CONTAINED,
      address: "4 Herbert Macaulay Way, Yaba",
      neighbourhood: "Yaba",
      lga: "Mainland",
      state: "Lagos",
      latitude: 6.5095,
      longitude: 3.3711,
      bedrooms: 0,
      bathrooms: 1,
      toilets: 1,
      parkingSpaces: 0,
      sizeInSqm: 35,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.PREPAID_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.CEILING_FAN,
        AmenityType.INTERNET_CABLE,
      ],
      annualRent: 650000,
      cautionFee: 650000,
      serviceCharge: 0,
    },
    {
      landlordId: landlord1.id,
      title: "Luxury 4-Bedroom Duplex in Banana Island",
      description:
        "An exquisite 4-bedroom fully detached duplex on the exclusive Banana Island. The property features marble floors throughout, a chef's kitchen with island, a home theatre room, a private swimming pool, and a boys' quarters. Smart home system controls lighting, security, and climate. Available immediately.",
      propertyType: PropertyType.DUPLEX,
      address: "3 Bourdillon Close, Banana Island",
      neighbourhood: "Banana Island",
      lga: "Eti-Osa",
      state: "Lagos",
      latitude: 6.453,
      longitude: 3.4358,
      bedrooms: 4,
      bathrooms: 5,
      toilets: 6,
      parkingSpaces: 4,
      sizeInSqm: 540,
      isFurnished: true,
      isServiced: true,
      isNewBuild: true,
      amenities: [
        AmenityType.CONSTANT_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.BOREHOLE,
        AmenityType.SECURITY_GUARD,
        AmenityType.CCTV,
        AmenityType.GATED_ESTATE,
        AmenityType.INTERCOM,
        AmenityType.SWIMMING_POOL,
        AmenityType.GYM,
        AmenityType.PARKING_SPACE,
        AmenityType.INTERNET_FIBRE,
        AmenityType.AIR_CONDITIONING,
        AmenityType.GARDEN,
        AmenityType.BALCONY,
        AmenityType.SERVANTS_QUARTERS,
        AmenityType.GENERATOR_PRIVATE,
      ],
      annualRent: 35000000,
      cautionFee: 35000000,
      serviceCharge: 2400000,
    },
    {
      landlordId: landlord1.id,
      title: "Mini Flat in Surulere",
      description:
        "A comfortable mini flat on the 2nd floor of a 3-storey building in Surulere. The living room is airy with good cross-ventilation. The kitchen has a gas cooker point and tiled countertops. The bedroom is spacious with a ceiling fan. Close to National Stadium, major hospitals, and Tejuosho market.",
      propertyType: PropertyType.MINI_FLAT,
      address: "22 Adeniran Ogunsanya Street, Surulere",
      neighbourhood: "Surulere",
      lga: "Surulere",
      state: "Lagos",
      latitude: 6.4968,
      longitude: 3.3534,
      bedrooms: 1,
      bathrooms: 1,
      toilets: 1,
      parkingSpaces: 1,
      sizeInSqm: 65,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.PREPAID_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.CEILING_FAN,
        AmenityType.GAS_COOKER,
        AmenityType.PARKING_SPACE,
      ],
      annualRent: 900000,
      cautionFee: 900000,
      serviceCharge: 0,
    },
    {
      landlordId: landlord1.id,
      title: "1-Bedroom Flat in Ajah",
      description:
        "A well-maintained 1-bedroom flat in the fast-growing Ajah corridor. The property is in a small, quiet compound with just 4 flats. The bedroom is large enough for a king bed and wardrobe. The bathroom is clean with constant water supply from a borehole. Close to Abraham Adesanya roundabout and major bus routes.",
      propertyType: PropertyType.ONE_BEDROOM,
      address: "5 Ado Road, Ajah",
      neighbourhood: "Ajah",
      lga: "Eti-Osa",
      state: "Lagos",
      latitude: 6.4714,
      longitude: 3.56,
      bedrooms: 1,
      bathrooms: 1,
      toilets: 1,
      parkingSpaces: 1,
      sizeInSqm: 75,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.PREPAID_ELECTRICITY,
        AmenityType.BOREHOLE,
        AmenityType.CEILING_FAN,
        AmenityType.PARKING_SPACE,
      ],
      annualRent: 1100000,
      cautionFee: 1100000,
      serviceCharge: 0,
    },
    // ── Abuja listings (Landlord 2 — Amaka) ──
    {
      landlordId: landlord2.id,
      title: "3-Bedroom Flat in Maitama",
      description:
        "A premium 3-bedroom flat in Maitama, Abuja's most prestigious residential district. All three bedrooms are en-suite with American Standard fittings. The living area opens to a large terrace overlooking a well-manicured estate garden. Estate has 24/7 security, CCTV, and a backup generator. Steps from Transcorp Hilton.",
      propertyType: PropertyType.THREE_BEDROOM,
      address: "12 Aguiyi-Ironsi Street, Maitama",
      neighbourhood: "Maitama",
      lga: "Municipal Area Council",
      state: "Abuja (FCT)",
      latitude: 9.082,
      longitude: 7.4891,
      bedrooms: 3,
      bathrooms: 3,
      toilets: 4,
      parkingSpaces: 2,
      sizeInSqm: 210,
      isFurnished: false,
      isServiced: true,
      isNewBuild: false,
      amenities: [
        AmenityType.CONSTANT_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.SECURITY_GUARD,
        AmenityType.CCTV,
        AmenityType.GATED_ESTATE,
        AmenityType.INTERCOM,
        AmenityType.PARKING_SPACE,
        AmenityType.INTERNET_FIBRE,
        AmenityType.BALCONY,
        AmenityType.GENERATOR_COMMON,
      ],
      annualRent: 6500000,
      cautionFee: 6500000,
      serviceCharge: 480000,
    },
    {
      landlordId: landlord2.id,
      title: "2-Bedroom Flat in Wuse 2",
      description:
        "A neat and affordable 2-bedroom flat in the commercial heart of Wuse 2. The property is on the ground floor of a 4-storey building with a reliable borehole and prepaid meter. Both bedrooms are a good size with ceiling fans installed. Kitchen has tiled floors and a fitted cooker hood. Walking distance to Banex Plaza and Ceddi Plaza.",
      propertyType: PropertyType.TWO_BEDROOM,
      address: "7 Aminu Kano Crescent, Wuse 2",
      neighbourhood: "Wuse 2",
      lga: "Municipal Area Council",
      state: "Abuja (FCT)",
      latitude: 9.0579,
      longitude: 7.4951,
      bedrooms: 2,
      bathrooms: 2,
      toilets: 2,
      parkingSpaces: 1,
      sizeInSqm: 110,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.PREPAID_ELECTRICITY,
        AmenityType.BOREHOLE,
        AmenityType.CEILING_FAN,
        AmenityType.PARKING_SPACE,
        AmenityType.SECURITY_GUARD,
      ],
      annualRent: 2200000,
      cautionFee: 2200000,
      serviceCharge: 0,
    },
    // ── Port Harcourt listings (Landlord 2 — Amaka) ──
    {
      landlordId: landlord2.id,
      title: "3-Bedroom Duplex in GRA Phase 2, Port Harcourt",
      description:
        "A well-finished 3-bedroom duplex in the serene GRA Phase 2, Port Harcourt. The duplex features a split-level living area, an expansive kitchen with island breakfast bar, and a master bedroom suite on the upper floor. The compound has a small garden and dedicated parking for 2 cars. Generator and borehole included.",
      propertyType: PropertyType.DUPLEX,
      address: "18 Peter Odili Road, GRA Phase 2",
      neighbourhood: "GRA Phase 2",
      lga: "Port Harcourt",
      state: "Rivers",
      latitude: 4.8156,
      longitude: 7.0498,
      bedrooms: 3,
      bathrooms: 3,
      toilets: 4,
      parkingSpaces: 2,
      sizeInSqm: 230,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.CONSTANT_ELECTRICITY,
        AmenityType.BOREHOLE,
        AmenityType.WATER_SUPPLY,
        AmenityType.SECURITY_GUARD,
        AmenityType.PARKING_SPACE,
        AmenityType.GENERATOR_PRIVATE,
        AmenityType.CEILING_FAN,
        AmenityType.GARDEN,
      ],
      annualRent: 3800000,
      cautionFee: 3800000,
      serviceCharge: 0,
    },
    {
      landlordId: landlord2.id,
      title: "Self-Contained BQ in Rumuola, Port Harcourt",
      description:
        "A clean boys' quarters (BQ) apartment ideal for a single professional or student. Private entrance, private bathroom, and a kitchenette area. Located in a quiet residential street in Rumuola. Prepaid electricity meter in unit. Walking distance to University of Port Harcourt Teaching Hospital (UPTH).",
      propertyType: PropertyType.BOYS_QUARTERS,
      address: "3 Rumuola Road, Rumuola",
      neighbourhood: "Rumuola",
      lga: "Obio-Akpor",
      state: "Rivers",
      latitude: 4.8374,
      longitude: 7.01,
      bedrooms: 0,
      bathrooms: 1,
      toilets: 1,
      parkingSpaces: 0,
      sizeInSqm: 28,
      isFurnished: false,
      isServiced: false,
      isNewBuild: false,
      amenities: [
        AmenityType.PREPAID_ELECTRICITY,
        AmenityType.WATER_SUPPLY,
        AmenityType.CEILING_FAN,
      ],
      annualRent: 380000,
      cautionFee: 380000,
      serviceCharge: 0,
    },
  ];

  // Cloudinary placeholder photo URLs (realistic Cloudinary format)
  const photoSets: string[][] = listingsData.map((_, index) => samplePhotosFor(index, 4));

  for (let i = 0; i < listingsData.length; i++) {
    const data = listingsData[i];
    const photos = photoSets[i];

    const property = await prisma.property.create({
      data: {
        id: `demo-property-${String(i + 1).padStart(2, "0")}`,
        landlordId: data.landlordId,
        title: data.title,
        description: data.description,
        propertyType: data.propertyType,
        address: data.address,
        neighbourhood: data.neighbourhood,
        lga: data.lga,
        state: data.state,
        latitude: data.latitude,
        longitude: data.longitude,
        bedrooms: data.bedrooms,
        bathrooms: data.bathrooms,
        toilets: data.toilets,
        parkingSpaces: data.parkingSpaces,
        sizeInSqm: data.sizeInSqm,
        isFurnished: data.isFurnished,
        isServiced: data.isServiced,
        isNewBuild: data.isNewBuild,
        photos: {
          create: photos.map((url, index) => ({
            url,
            publicId: `listings/${url.split("/").pop()?.split(".")[0] ?? `photo-${index}`}`,
            altText: `${data.title} — photo ${index + 1}`,
            isCover: index === 0,
            displayOrder: index,
          })),
        },
        amenities: {
          create: data.amenities.map((type) => ({ type })),
        },
      },
    });

    await prisma.listing.create({
      data: {
        id: sampleListingId(i),
        propertyId: property.id,
        landlordId: data.landlordId,
        status: ListingStatus.ACTIVE,
        dealType: "RENT",
        price: data.annualRent,
        annualRent: data.annualRent,
        cautionFee: data.cautionFee,
        agencyFee: 0,
        serviceCharge: data.serviceCharge,
        legalFee: 50000,
        availableFrom: new Date(),
        minimumLeaseTerm: 12,
        publishedAt: new Date(),
      },
    });

    console.info(`✅ Created listing ${i + 1}/${SAMPLE_RENTAL_COUNT}: ${data.title}`);
  }

  // ── Create sample reviews ──────────────────────────────────────────────

  {
    await prisma.review.create({
      data: {
        listingId: sampleListingId(5),
        reviewerId: tenant1.id,
        revieweeId: landlord1.id,
        rating: 5,
        title: "Excellent landlord — very responsive and transparent",
        body: "Mr Emeka was incredibly straightforward throughout the process. No hidden fees, no surprises. The property was exactly as described. I saved over ₦600,000 in agent fees by using Lettr. Highly recommended.",
        isVerified: false,
      },
    });

    await prisma.review.create({
      data: {
        listingId: sampleListingId(5),
        reviewerId: tenant2.id,
        revieweeId: landlord1.id,
        rating: 4,
        title: "Great property, minor maintenance delay",
        body: "The flat is beautiful and well-located. Landlord responded promptly to my inquiry. The only issue was a small delay in fixing a leaking tap but it was resolved within a week. Would rent again.",
        isVerified: false,
      },
    });
  }

  console.info("✅ Created sample reviews");

  await seedMarketplaceSamples(prisma, defaultPassword, landlord2.id);
  await seedVerificationSamples(prisma, defaultPassword);
}

/** Stage B: an agent, a developer, and sale and land listings. */
async function seedMarketplaceSamples(prisma: PrismaClient, passwordHash: string, amakaId: string) {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();

  await prisma.user.create({
    data: {
      id: SAMPLE_IDS.bisi,
      email: "bisi@lettr-test.com",
      phone: "+2348023456789",
      passwordHash,
      role: UserRole.LANDLORD,
      firstName: "Bisi",
      lastName: "Adeyemi",
      isEmailVerified: true,
      landlordProfile: {
        create: {
          listerType: "AGENT",
          businessName: "Adeyemi Realty",
          bio: "Estate agent covering Lekki, Ajah and Ikoyi. I list for owners who have given me written authority to sell.",
          cacNumber: "BN 0000001 (sample)",
          professionalLicence: "Sample agent licence 0142",
          officeAddress: "Admiralty Way, Lekki Phase 1, Lagos",
          verificationStatus: "VERIFIED",
          verifiedAt: new Date("2025-06-10"),
        },
      },
    },
  });
  await prisma.user.create({
    data: {
      id: SAMPLE_IDS.zuma,
      email: "zuma@lettr-test.com",
      phone: "+2348034567890",
      passwordHash,
      role: UserRole.LANDLORD,
      firstName: "Ibrahim",
      lastName: "Musa",
      isEmailVerified: true,
      landlordProfile: {
        create: {
          listerType: "DEVELOPER",
          businessName: "Zuma Estates Ltd",
          bio: "We buy, survey and service plots in Lagos and Abuja and sell them with documents in order.",
          cacNumber: "RC 0000002 (sample)",
          officeAddress: "Ahmadu Bello Way, Garki, Abuja",
          verificationStatus: "VERIFIED",
          verifiedAt: new Date("2025-03-02"),
        },
      },
    },
  });
  console.info("✅ Created agent Bisi Adeyemi and developer Zuma Estates");

  type Sample = {
    landlordId: string;
    title: string;
    description: string;
    propertyType: PropertyType;
    address: string;
    neighbourhood: string;
    lga: string;
    state: string;
    latitude: number;
    longitude: number;
    bedrooms: number;
    bathrooms: number;
    toilets: number;
    sizeInSqm: number;
    price: number;
    isPriceNegotiable: boolean;
    titleType: "CERTIFICATE_OF_OCCUPANCY" | "GOVERNORS_CONSENT" | "EXCISION";
    land?: { landUse: "RESIDENTIAL" | "COMMERCIAL"; plots: number; terrain: "DRY"; isFenced: boolean; hasRoadAccess: boolean };
    promotedDays?: number;
  };
  const samples: Sample[] = [
    {
      landlordId: SAMPLE_IDS.bisi,
      title: "4-bedroom semi-detached duplex with BQ, Ajah",
      description:
        "Finished 4-bedroom semi-detached duplex in a gated estate off Addo Road. All rooms en suite, fitted kitchen, a boys' quarters and parking for three cars. Governor's Consent available for your lawyer to check. Listed with the owner's written authority.",
      propertyType: PropertyType.DUPLEX,
      address: "Plot 9, Ocean Breeze Estate, Addo Road",
      neighbourhood: "Ajah",
      lga: "Eti-Osa",
      state: "Lagos",
      latitude: 6.4698,
      longitude: 3.5852,
      bedrooms: 4,
      bathrooms: 5,
      toilets: 5,
      sizeInSqm: 320,
      price: 85_000_000,
      isPriceNegotiable: true,
      titleType: "GOVERNORS_CONSENT",
      promotedDays: 5,
    },
    {
      landlordId: amakaId,
      title: "3-bedroom terrace house, Gwarinpa",
      description:
        "Well-kept 3-bedroom terrace in a quiet close in Gwarinpa, close to schools and the 3rd Avenue shops. Prepaid meter, borehole, and a small garden. Certificate of Occupancy in my name. I am the owner and selling directly.",
      propertyType: PropertyType.TERRACE,
      address: "14 Close C, 6th Avenue, Gwarinpa",
      neighbourhood: "Gwarinpa",
      lga: "Municipal Area Council",
      state: "Abuja (FCT)",
      latitude: 9.1099,
      longitude: 7.4042,
      bedrooms: 3,
      bathrooms: 3,
      toilets: 4,
      sizeInSqm: 210,
      price: 65_000_000,
      isPriceNegotiable: false,
      titleType: "CERTIFICATE_OF_OCCUPANCY",
    },
    {
      landlordId: SAMPLE_IDS.zuma,
      title: "600 sqm residential plot, Ibeju-Lekki",
      description:
        "Dry, level 600 square metre plot in a serviced layout two minutes from the Lekki-Epe Expressway. Excision gazetted; survey plan ready for your surveyor to chart. Road access in place. Inspection any weekday.",
      propertyType: PropertyType.LAND,
      address: "Plot 31, Zuma Gardens, Lekki-Epe Expressway",
      neighbourhood: "Ibeju-Lekki",
      lga: "Ibeju-Lekki",
      state: "Lagos",
      latitude: 6.4473,
      longitude: 3.9283,
      bedrooms: 0,
      bathrooms: 0,
      toilets: 0,
      sizeInSqm: 600,
      price: 18_000_000,
      isPriceNegotiable: true,
      titleType: "EXCISION",
      land: { landUse: "RESIDENTIAL", plots: 1, terrain: "DRY", isFenced: false, hasRoadAccess: true },
    },
    {
      landlordId: SAMPLE_IDS.zuma,
      title: "1,200 sqm commercial plot, Lugbe",
      description:
        "Two adjoining plots facing the Airport Road service lane in Lugbe, suitable for a filling station, showroom or offices. Fenced, dry and with direct road access. Certificate of Occupancy for the combined plot.",
      propertyType: PropertyType.LAND,
      address: "Plot 112, Airport Road service lane",
      neighbourhood: "Lugbe",
      lga: "Municipal Area Council",
      state: "Abuja (FCT)",
      latitude: 8.9806,
      longitude: 7.3787,
      bedrooms: 0,
      bathrooms: 0,
      toilets: 0,
      sizeInSqm: 1200,
      price: 45_000_000,
      isPriceNegotiable: false,
      titleType: "CERTIFICATE_OF_OCCUPANCY",
      land: { landUse: "COMMERCIAL", plots: 2, terrain: "DRY", isFenced: true, hasRoadAccess: true },
    },
  ];

  for (let j = 0; j < samples.length; j++) {
    const data = samples[j];
    const index = SAMPLE_RENTAL_COUNT + j;
    const number = String(index + 1).padStart(2, "0");
    const property = await prisma.property.create({
      data: {
        id: `demo-property-${number}`,
        landlordId: data.landlordId,
        title: data.title,
        description: data.description,
        propertyType: data.propertyType,
        address: data.address,
        neighbourhood: data.neighbourhood,
        lga: data.lga,
        state: data.state,
        latitude: data.latitude,
        longitude: data.longitude,
        bedrooms: data.bedrooms,
        bathrooms: data.bathrooms,
        toilets: data.toilets,
        sizeInSqm: data.sizeInSqm,
        titleType: data.titleType,
        photos: {
          create: (data.propertyType === "LAND" ? sampleLandPhotosFor(index, 3) : samplePhotosFor(index, 3)).map((url, k) => ({
            url,
            publicId: `listings/${url.split("/").pop()?.split(".")[0] ?? `photo-${k}`}`,
            altText: `${data.title} — photo ${k + 1}`,
            isCover: k === 0,
            displayOrder: k,
          })),
        },
        ...(data.land && { landDetails: { create: data.land } }),
      },
    });
    const promotedUntil = data.promotedDays ? new Date(now + data.promotedDays * day) : null;
    await prisma.listing.create({
      data: {
        id: sampleListingId(index),
        propertyId: property.id,
        landlordId: data.landlordId,
        status: ListingStatus.ACTIVE,
        dealType: "SALE",
        price: data.price,
        isPriceNegotiable: data.isPriceNegotiable,
        availableFrom: new Date(),
        publishedAt: new Date(now - 3 * day),
        expiresAt: new Date(now + 57 * day),
        authorityConfirmedAt: new Date(now - 3 * day),
        promotedUntil,
        ...(promotedUntil && {
          promotions: {
            create: { purchasedById: data.landlordId, plan: "FEATURED_7_DAYS", status: "ACTIVE", startsAt: new Date(now - 2 * day), endsAt: promotedUntil },
          },
        }),
      },
    });
    if (data.land?.landUse === "COMMERCIAL") {
      await prisma.verificationCheck.create({
        data: {
          kind: "TITLE_DOCUMENT",
          status: "PASSED",
          propertyId: property.id,
          summary: "Certificate of Occupancy sighted; the name matches the seller (sample check)",
          completedAt: new Date(now - 2 * day),
        },
      });
    }
    console.info(`✅ Created sale listing ${j + 1}/${samples.length}: ${data.title}`);
  }
}

/**
 * Stage C: two partner firms, a partner sign-in, and verification requests at three
 * stages (to assign, with the partner, and completed) so each role has something to do.
 */
async function seedVerificationSamples(prisma: PrismaClient, passwordHash: string) {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const lawyers = await prisma.verificationPartner.create({
    data: {
      id: "demo-partner-lawyers",
      name: "Okafor & Bello Legal (sample)",
      kind: "LAWYER",
      licenceNumber: "NBA/LAG/0000 (sample)",
      regulator: "NBA",
      states: ["Lagos", "Ogun", "FCT"],
      contactEmail: "partners@lettr-test.com",
      notes: "Sample firm for the demo. Not a real practice.",
    },
  });
  const surveyors = await prisma.verificationPartner.create({
    data: {
      id: "demo-partner-surveyors",
      name: "Coastline Surveys (sample)",
      kind: "SURVEYOR",
      licenceNumber: "SURCON/R/0000 (sample)",
      regulator: "SURCON",
      states: ["Lagos", "Ogun"],
      contactEmail: "surveys@lettr-test.com",
      notes: "Sample firm for the demo. Not a real practice.",
    },
  });
  await prisma.user.create({
    data: {
      id: SAMPLE_IDS.partner,
      email: "folake@lettr-test.com",
      passwordHash,
      role: UserRole.PARTNER,
      firstName: "Folake",
      lastName: "Okafor",
      isEmailVerified: true,
      partnerId: lawyers.id,
    },
  });
  await prisma.user.create({
    data: { id: "demo-partner-dayo", email: "dayo@lettr-test.com", passwordHash, role: UserRole.PARTNER, firstName: "Dayo", lastName: "Bello", isEmailVerified: true, partnerId: surveyors.id },
  });

  const land = await prisma.listing.findMany({
    where: { dealType: "SALE", status: "ACTIVE", property: { propertyType: "LAND" } },
    select: { id: true, propertyId: true },
    orderBy: { id: "asc" },
  });
  const homes = await prisma.listing.findFirst({ where: { dealType: "SALE", status: "ACTIVE", property: { propertyType: { not: "LAND" } } }, select: { id: true } });
  if (land.length < 2 || !homes) return;

  async function paid(n: number, listingId: string, userId: string, pkg: "TITLE_SEARCH" | "SURVEY_CHECK", price: number, paidDaysAgo: number) {
    const reference = `LTR-MP-DEMOVERIFY${String(n).padStart(4, "0")}`;
    const payment = await prisma.marketplacePayment.create({
      data: {
        userId,
        purpose: "VERIFICATION_REPORT",
        status: "SUCCEEDED",
        amount: price,
        description: `${pkg === "TITLE_SEARCH" ? "Title search" : "Survey check"} (sample)`,
        listingId,
        reference,
        paidAt: new Date(now - paidDaysAgo * day),
        paystackData: { simulated: true },
      },
    });
    return { paymentId: payment.id, paidAt: payment.paidAt };
  }

  // 1. Paid and waiting for an admin to assign a firm.
  await prisma.verificationRequest.create({
    data: {
      reference: "VR-DEMO01",
      package: "TITLE_SEARCH",
      status: "PAID",
      listingId: homes.id,
      requestedById: SAMPLE_IDS.ngozi,
      requesterIsLister: false,
      price: 50_000,
      partnerFee: 35_000,
      notes: "The seller showed me a Governor's Consent in the name of Mr Adewale (sample note).",
      ...(await paid(1, homes.id, SAMPLE_IDS.ngozi, "TITLE_SEARCH", 50_000, 1)),
    },
  });

  // 2. With the law firm, in progress: the partner demo account has this to finish.
  await prisma.verificationRequest.create({
    data: {
      reference: "VR-DEMO02",
      package: "TITLE_SEARCH",
      status: "IN_PROGRESS",
      listingId: land[0]!.id,
      requestedById: SAMPLE_IDS.tunde,
      requesterIsLister: false,
      price: 50_000,
      partnerFee: 35_000,
      partnerId: lawyers.id,
      assignedAt: new Date(now - 2 * day),
      startedAt: new Date(now - 1 * day),
      dueAt: new Date(now + 5 * day),
      ...(await paid(2, land[0]!.id, SAMPLE_IDS.tunde, "TITLE_SEARCH", 50_000, 3)),
    },
  });

  // 3. Completed survey check: Tunde can read the report; it stays private to him.
  const findings = [
    {
      kind: "LAND_SURVEY",
      result: "CONFIRMED",
      note: "Survey plan charted at the Office of the Surveyor-General. The coordinates match the plan and the land is free from government acquisition (sample finding).",
      reference: "CHART-SAMPLE-0193",
    },
  ];
  const completedAt = new Date(now - 1 * day);
  const done = await prisma.verificationRequest.create({
    data: {
      reference: "VR-DEMO03",
      package: "SURVEY_CHECK",
      status: "COMPLETED",
      listingId: land[1]!.id,
      requestedById: SAMPLE_IDS.tunde,
      requesterIsLister: false,
      price: 60_000,
      partnerFee: 42_000,
      partnerId: surveyors.id,
      assignedAt: new Date(now - 9 * day),
      startedAt: new Date(now - 8 * day),
      dueAt: new Date(now + 1 * day),
      outcome: "CLEAR",
      summary: "The survey plan charts correctly and the land is not under government acquisition.",
      findings,
      reportFileId: DEMO_DOCUMENT_ID,
      submittedAt: new Date(now - 2 * day),
      submittedById: "demo-partner-dayo",
      reviewedById: SAMPLE_IDS.admin,
      completedAt,
      ...(await paid(3, land[1]!.id, SAMPLE_IDS.tunde, "SURVEY_CHECK", 60_000, 10)),
    },
  });
  await prisma.verificationCheck.create({
    data: {
      kind: "LAND_SURVEY",
      status: "PASSED",
      propertyId: land[1]!.propertyId,
      provider: surveyors.name,
      summary: `Survey plan charting confirmed by ${surveyors.name} (SURCON) on ${completedAt.toDateString()}`,
      findings: findings[0],
      requestId: done.id,
      isPublic: false,
      performedById: SAMPLE_IDS.admin,
      completedAt,
      expiresAt: new Date(completedAt.getTime() + 180 * day),
    },
  });
  console.info("✅ Created verification partners and sample requests");
}
