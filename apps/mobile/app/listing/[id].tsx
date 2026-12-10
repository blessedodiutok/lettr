import { Feather } from "@expo/vector-icons";
import { AMENITY_LABELS, LAND_TERRAIN_LABELS, REPORT_REASON_LABELS, VERIFICATION_KIND_LABELS } from "@lettr/types";
import { formatDate, formatListingPrice, formatPropertyType, optimizeImage, pluralise } from "@lettr/utils";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Dimensions, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormError } from "../../components/AuthScreen";
import { CostBreakdown, SaveButton } from "../../components/listing";
import { Avatar, Button, Card, COLORS, ErrorBox, ScreenHeader, Skeleton, StatusPill } from "../../components/ui";
import { useCreateInquiry, useInquiryForListing, useListing, useReportListing } from "../../hooks/data";
import { errorCode, errorData, errorMessage } from "../../lib/api";
import { isLand, isSale, listerTypeLabel, listingNoun, propertyFacts, titleTypeLabel } from "../../lib/marketplace";
import type { Listing } from "../../lib/types";
import { useAuthStore } from "../../stores/auth";

const WIDTH = Dimensions.get("window").width;

function Gallery({ listing }: { listing: Listing }) {
  const [index, setIndex] = useState(0);
  const photos = [...listing.property.photos].sort((a, b) => a.displayOrder - b.displayOrder);
  if (!photos.length) return <View style={{ height: WIDTH * 0.66 }} className="bg-surface-2" />;
  return (
    <View>
      <FlatList
        data={photos}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.id}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / WIDTH))}
        renderItem={({ item }) => (
          <Image source={{ uri: optimizeImage(item.url, 1080) }} style={{ width: WIDTH, height: WIDTH * 0.72 }} contentFit="cover" accessibilityLabel={item.altText ?? listing.property.title} />
        )}
      />
      <View className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1">
        <Text className="font-sans-bold text-xs text-white">
          {index + 1} / {photos.length}
        </Text>
      </View>
      <View className="absolute right-3 top-3">
        <SaveButton listing={listing} />
      </View>
    </View>
  );
}

function Composer({ listing, open, onClose }: { listing: Listing; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const create = useCreateInquiry();
  const [message, setMessage] = useState(
    isSale(listing)
      ? `Hello ${listing.landlord.firstName}, I'm interested in buying ${listing.property.title}. Is it still available, and when could I inspect it and see the title documents?`
      : `Hello ${listing.landlord.firstName}, I'm interested in ${listing.property.title}. Is it still available, and when could I come to see it?`,
  );
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 justify-end bg-black/40">
        <View style={{ paddingBottom: insets.bottom + 16 }} className="gap-3 rounded-t-3xl bg-surface p-5">
          <Text className="font-display text-2xl text-ink">Message {listing.landlord.firstName}</Text>
          <Text className="font-sans text-sm text-muted">Introduce yourself. Listers reply faster when they know who you are.</Text>
          <TextInput
            multiline
            value={message}
            onChangeText={setMessage}
            maxLength={1000}
            accessibilityLabel="Your message"
            className="min-h-[140px] rounded-lg border border-line-strong p-3 font-sans text-[15px] text-ink"
            style={{ textAlignVertical: "top" }}
          />
          <FormError message={create.isError && errorCode(create.error) !== "INQUIRY_EXISTS" ? errorMessage(create.error) : null} />
          <View className="flex-row gap-2">
            <Button className="flex-1" variant="secondary" onPress={onClose}>
              Cancel
            </Button>
            <Button
              className="flex-1"
              loading={create.isPending}
              disabled={message.trim().length < 20}
              onPress={() =>
                create.mutate(
                  { listingId: listing.id, message: message.trim() },
                  {
                    onSuccess: (thread) => {
                      onClose();
                      router.push(`/messages/${thread.id}`);
                    },
                    onError: (e) => {
                      const existing = errorData<{ inquiryId: string }>(e);
                      if (existing) {
                        onClose();
                        router.push(`/messages/${existing.inquiryId}`);
                      }
                    },
                  },
                )
              }
            >
              Send
            </Button>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ActionBar({ listing }: { listing: Listing }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status, user } = useAuthStore();
  const tenant = user?.role === "TENANT";
  const thread = useInquiryForListing(listing.id, status === "authenticated" && tenant);
  const [composing, setComposing] = useState(false);

  let action: React.ReactNode;
  if (status !== "authenticated") {
    action = <Button onPress={() => router.push("/(auth)/signup")}>Message {listing.landlord.firstName}</Button>;
  } else if (!tenant) {
    action = null;
  } else if (thread.isPending) {
    action = <Skeleton className="h-11 w-40" />;
  } else {
    const inquiry = thread.data;
    const closed = !inquiry || ["DECLINED", "EXPIRED"].includes(inquiry.status);
    if (closed) {
      action = listing.status === "ACTIVE" ? <Button onPress={() => setComposing(true)}>Message {listing.landlord.firstName}</Button> : <Text className="font-sans text-sm text-muted">No longer available</Text>;
    } else if (inquiry.tenancy) {
      action = <Button onPress={() => router.push(`/tenancy/${inquiry.tenancy!.id}`)}>Your tenancy</Button>;
    } else if (inquiry.status === "ACCEPTED") {
      action = (
        <Button variant="accent" onPress={() => router.push(`/pay/${listing.id}`)}>
          Pay into escrow
        </Button>
      );
    } else {
      action = (
        <Button variant={inquiry.status === "OFFER_MADE" ? "accent" : "primary"} onPress={() => router.push(`/messages/${inquiry.id}`)}>
          {inquiry.status === "OFFER_MADE" ? "Review offer" : "Open chat"}
        </Button>
      );
    }
  }

  return (
    <View style={{ paddingBottom: insets.bottom + 12 }} className="flex-row items-center justify-between gap-3 border-t border-line bg-surface px-4 pt-3">
      <View>
        <Text className="font-sans-bold text-lg text-ink">{formatListingPrice(listing)}</Text>
        <Text className="font-sans text-xs text-muted">
          {isSale(listing) ? `Asking price${listing.isPriceNegotiable ? " · negotiable" : ""}` : "No agent fee"}
        </Text>
      </View>
      {action}
      <Composer listing={listing} open={composing} onClose={() => setComposing(false)} />
    </View>
  );
}

/** Shown on every sale and land listing: Lettr takes no money for sales. */
function BuyerSafety({ land }: { land: boolean }) {
  const points = [
    "Lettr doesn't take or hold money for sales. Agree the price and pay with your own lawyer, not through Lettr.",
    `Never pay to view, and never pay a deposit before you have seen the ${land ? "land" : "property"} and checked the documents.`,
    `Ask your lawyer to search the title at the state land registry${land ? " and a surveyor to chart the survey plan" : ""}.`,
    "Pay only into an account in the name of the owner on the title, and get a signed receipt and deed.",
  ];
  return (
    <View className="gap-2 rounded-xl border border-warn/30 bg-warn-soft p-4">
      <View className="flex-row items-center gap-2">
        <Feather name="alert-triangle" size={16} color="#8E5508" />
        <Text className="font-sans-bold text-base text-ink">Before you pay anything</Text>
      </View>
      {points.map((point) => (
        <Text key={point} className="font-sans text-sm leading-5 text-ink-2">
          • {point}
        </Text>
      ))}
    </View>
  );
}

function DocumentsAndChecks({ listing }: { listing: Listing }) {
  const title = titleTypeLabel(listing.property.titleType);
  const checks = listing.checks ?? [];
  const land = listing.property.landDetails;
  const landFacts = land
    ? [
        land.terrain ? (LAND_TERRAIN_LABELS[land.terrain as keyof typeof LAND_TERRAIN_LABELS] ?? land.terrain) : null,
        land.isFenced ? "Fenced" : "Not fenced",
        land.hasRoadAccess ? "Road access" : "No road access",
      ].filter(Boolean)
    : [];
  if (!title && !checks.length && !landFacts.length) return null;
  return (
    <Card>
      <Text className="mb-2 font-sans-bold text-base text-ink">Documents and checks</Text>
      {title && (
        <Text className="font-sans text-sm text-ink-2">
          {title} <Text className="text-muted">(stated by the {listing.landlord.landlordProfile?.listerType === "AGENT" ? "agent" : "seller"})</Text>
        </Text>
      )}
      {checks.map((check) => (
        <View key={`${check.kind}-${check.completedAt}`} className="mt-1.5 flex-row gap-2">
          <Feather name="check-circle" size={15} color={COLORS.ok} style={{ marginTop: 2 }} />
          <Text className="flex-1 font-sans text-sm text-ink-2">
            <Text className="font-sans-bold text-ink">{VERIFICATION_KIND_LABELS[check.kind as keyof typeof VERIFICATION_KIND_LABELS] ?? check.kind}</Text>
            {check.summary ? `: ${check.summary}` : ""}
            {check.completedAt ? ` · ${formatDate(check.completedAt)}` : ""}
          </Text>
        </View>
      ))}
      {landFacts.length > 0 && <Text className="mt-2 font-sans text-sm text-ink-2">{landFacts.join(" · ")}</Text>}
      <Text className="mt-2 font-sans text-xs text-muted">A check by Lettr is not a legal search. Your own lawyer should still verify the title before you pay.</Text>
    </Card>
  );
}

function ReportListing({ listing }: { listing: Listing }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status, user } = useAuthStore();
  const report = useReportListing(listing.id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  if (user?.id === listing.landlordId) return null;
  const close = () => {
    setOpen(false);
    report.reset();
  };
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => (status === "authenticated" ? setOpen(true) : router.push("/(auth)/login"))} className="flex-row items-center gap-1.5 self-start py-2">
        <Feather name="flag" size={14} color={COLORS.muted} />
        <Text className="font-sans text-[13px] text-muted">Report this listing</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 justify-end bg-black/40">
          <View style={{ paddingBottom: insets.bottom + 16 }} className="gap-3 rounded-t-3xl bg-surface p-5">
            <Text className="font-display text-2xl text-ink">Report this listing</Text>
            {report.isSuccess ? (
              <>
                <Text className="font-sans text-[15px] text-ink-2">Thanks. Lettr&apos;s team will look at it. The lister isn&apos;t told who reported it.</Text>
                <Button onPress={close}>Done</Button>
              </>
            ) : (
              <>
                <View className="flex-row flex-wrap gap-2">
                  {Object.entries(REPORT_REASON_LABELS).map(([value, label]) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: reason === value }}
                      onPress={() => setReason(value)}
                      className={`rounded-full border px-3 py-2 ${reason === value ? "border-navy bg-navy" : "border-line-strong bg-surface"}`}
                    >
                      <Text className={`font-sans-medium text-[13px] ${reason === value ? "text-white" : "text-ink-2"}`}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  multiline
                  value={details}
                  onChangeText={setDetails}
                  maxLength={1000}
                  placeholder="What did you notice? (optional)"
                  placeholderTextColor="#8A97A6"
                  accessibilityLabel="Details"
                  className="min-h-[90px] rounded-lg border border-line-strong p-3 font-sans text-[15px] text-ink"
                  style={{ textAlignVertical: "top" }}
                />
                <FormError message={report.isError ? errorMessage(report.error) : null} />
                <View className="flex-row gap-2">
                  <Button className="flex-1" variant="secondary" onPress={close}>
                    Cancel
                  </Button>
                  <Button className="flex-1" disabled={!reason} loading={report.isPending} onPress={() => report.mutate({ reason, details: details.trim() || undefined })}>
                    Send report
                  </Button>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

export default function ListingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const listing = useListing(id);

  if (listing.isPending) {
    return (
      <View className="flex-1 bg-bg">
        <ScreenHeader />
        <Skeleton className="h-72 rounded-none" />
      </View>
    );
  }
  if (listing.isError || !listing.data) {
    return (
      <View className="flex-1 bg-bg">
        <ScreenHeader />
        <View className="p-4">
          <ErrorBox message={errorMessage(listing.error, "This listing isn't available.")} />
        </View>
      </View>
    );
  }

  const l = listing.data;
  const p = l.property;
  const sale = isSale(l);
  const lister = l.landlord.landlordProfile;
  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title={p.neighbourhood} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Gallery listing={l} />
        <View className="gap-5 p-4">
          <View className="gap-1.5">
            {l.status !== "ACTIVE" && <StatusPill kind="listing" status={l.status} />}
            <Text className="font-display text-[28px] leading-[34px] text-ink">{p.title}</Text>
            <Text className="font-sans text-[15px] text-muted">
              {sale ? "For sale" : formatPropertyType(p.propertyType)} · {p.neighbourhood}, {p.lga}, {p.state}
            </Text>
            <Text className="font-sans text-sm text-ink-2">
              {sale
                ? propertyFacts(l).join(" · ")
                : [p.bedrooms ? pluralise(p.bedrooms, "bedroom", "bedrooms") : null, pluralise(p.bathrooms, "bathroom", "bathrooms"), `Available ${formatDate(l.availableFrom)}`]
                    .filter(Boolean)
                    .join(" · ")}
            </Text>
          </View>
          {sale && <BuyerSafety land={isLand(l)} />}
          {sale && <DocumentsAndChecks listing={l} />}
          {l.moveInCost && (
          <Card>
            <Text className="mb-3 font-sans-bold text-base text-ink">What you&apos;ll pay</Text>
            <CostBreakdown cost={l.moveInCost} />
            <Text className="mt-3 font-sans text-[13px] text-muted">Payment opens when the landlord offers you the home. Paystack holds your money until you confirm you have the keys.</Text>
          </Card>
          )}
          <View className="gap-2">
            <Text className="font-sans-bold text-base text-ink">About this {listingNoun(l)}</Text>
            <Text className="font-sans text-[15px] leading-6 text-ink-2">{p.description}</Text>
          </View>
          {p.amenities.length > 0 && (
            <View className="gap-2">
              <Text className="font-sans-bold text-base text-ink">What&apos;s included</Text>
              <Text className="font-sans text-[15px] leading-6 text-ink-2">
                {p.amenities.map((a) => AMENITY_LABELS[a.type as keyof typeof AMENITY_LABELS] ?? a.type).join(" · ")}
              </Text>
            </View>
          )}
          <Card className="flex-row items-center gap-3">
            <Avatar person={l.landlord} size={44} />
            <View className="flex-1">
              <Text className="font-sans-bold text-[15px] text-ink">
                {l.landlord.firstName} {l.landlord.lastName}
              </Text>
              <Text className="font-sans text-[13px] text-muted">
                {[
                  listerTypeLabel(lister?.listerType),
                  lister?.businessName,
                  lister?.verificationStatus === "VERIFIED" ? "ID verified" : null,
                  sale ? null : `${lister?.totalRentalsCompleted ?? 0} tenancies on Lettr`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          </Card>
          <ReportListing listing={l} />
        </View>
      </ScrollView>
      <ActionBar listing={l} />
    </View>
  );
}
