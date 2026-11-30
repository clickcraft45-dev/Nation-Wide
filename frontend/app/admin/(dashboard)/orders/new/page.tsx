"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock, Link2, Truck, UserRound, Warehouse } from "lucide-react";
import type {
  AddressBookDto,
  SavedPickupAddressDto,
  B2bOrderResultDto,
  CountryDto,
  CustomerDto,
  PickupSpotsDto,
  PickupTimeSlot,
  ResolvedMapsUrlDto,
} from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { googleMapsEnabled, type PickedAddress } from "@/lib/google-maps";
import { useToast } from "@/components/ui/toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PhoneInput } from "@/components/ui/phone-input";
import { PincodeInput } from "@/components/ui/pincode-input";
import { PostalCodeInput } from "@/components/ui/postal-code-input";
import { DateField } from "@/components/ui/date-field";
import { MapPinField } from "@/components/ui/map-pin-picker";
import { PartnerPicker } from "@/components/shipment/partner-picker";
import { searchCountries } from "@/lib/country-search";
import { cn } from "@/lib/utils/cn";
import { useFormDraft } from "@/lib/drafts";
import { SuggestionList } from "@/components/ui/suggestion-list";
import { isValidE164 } from "@/lib/dial-codes";

const TIME_SLOTS: { value: PickupTimeSlot; label: string }[] = [
  { value: "09:00-12:00", label: "9:00 AM - 12:00 PM" },
  { value: "12:00-15:00", label: "12:00 PM - 3:00 PM" },
  { value: "15:00-18:00", label: "3:00 PM - 6:00 PM" },
];

// The Google Maps hosts the backend will read (maps-url.ts), with something after the host.
const MAPS_LINK = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.)?google\.[a-z.]+|maps\.google\.com)\/\S+/i;

const todayIso = () => new Date().toISOString().slice(0, 10);

/** How the parcel reaches us: a partner collects it, or the customer brings it to the warehouse. */
type Handover = "pickup" | "dropoff";

interface PickupForm {
  contactName: string;
  contactPhone: string;
  contactAltPhone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  date: string;
  timeSlot: PickupTimeSlot;
  instructions: string;
  mapsUrl: string;
}

const emptyPickup: PickupForm = {
  contactName: "",
  contactPhone: "",
  contactAltPhone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  date: todayIso(),
  timeSlot: TIME_SLOTS[0].value,
  instructions: "",
  mapsUrl: "",
};

/**
 * Staff booking for a customer — a phone call or a walk-in — handed to a partner they choose.
 *
 * One collection, as many delivery addresses as the customer has, each with its own boxes and its
 * own contents: a business sending sarees to one address and dupattas to another books it once.
 * Their last pickup address, past recipients and the goods last sent to each are filled in and can
 * be overwritten; whatever is booked becomes next time's default. Each order is still created when
 * the partner completes the pickup, exactly as for a customer's own booking.
 *
 * Or a warehouse drop-off: no address, no partner. Staff weigh it at the counter (Warehouse
 * Drop-offs) and the price follows from the chosen carrier's rates, as it would at a door.
 */
export default function AdminNewOrderPage() {
  const router = useRouter();
  const { showToast } = useToast();
  // Warehouse Drop-offs links here with ?mode=dropoff.
  const searchParams = useSearchParams();
  const [handover, setHandover] = useState<Handover>(() =>
    searchParams.get("mode") === "dropoff" ? "dropoff" : "pickup",
  );
  const isDropOff = handover === "dropoff";

  // --- Customer ---
  const [tab, setTab] = useState<"existing" | "new">("existing");
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = useState<CustomerDto | null>(null);
  const [newCustomer, setNewCustomer] = useState({ name: "", phone: "", email: "" });
  const [newCustomerError, setNewCustomerError] = useState<string | null>(null);
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);

  // --- Booking ---
  const [pickup, setPickup] = useState<PickupForm>(emptyPickup);
  const [pickupLocation, setPickupLocation] = useState<{ lat: number; lng: number } | null>(null);
  // Every place this customer has been collected from, newest first.
  const [savedPickups, setSavedPickups] = useState<SavedPickupAddressDto[]>([]);
  const [isResolvingLink, setIsResolvingLink] = useState(false);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [partnerId, setPartnerId] = useState<string | null>(null);

  // --- Ship to: the country, then a carrier that ships there ---
  const [countries, setCountries] = useState<CountryDto[]>([]);
  const [destinationCountry, setDestinationCountry] = useState("");
  const [carriers, setCarriers] = useState<{ id: string; name: string }[] | null>(null);
  const [carriersFailed, setCarriersFailed] = useState(false);
  const [rateProviderId, setRateProviderId] = useState("");
  // Optional: the recipient's postal code, if the customer has it. Finds the country for staff.
  const [destination, setDestination] = useState({ postalCode: "", city: "", state: "" });
  const [results, setResults] = useState<B2bOrderResultDto[] | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());

  // The whole booking survives a refresh: the picked customer, the pickup, the destination and
  // the partner. Cleared once it is booked, and by "Book another".
  const draft = useFormDraft(
    "admin-new-order",
    {
      handover,
      tab,
      customer,
      newCustomer,
      pickup,
      pickupLocation,
      partnerId,
      destinationCountry,
      rateProviderId,
      destination,
      submissionKey,
    },
    (saved) => {
      // "New drop-off" from Warehouse Drop-offs wins over a pickup left half-booked.
      if (saved.handover && searchParams.get("mode") !== "dropoff") setHandover(saved.handover);
      setTab(saved.tab);
      setCustomer(saved.customer);
      setNewCustomer(saved.newCustomer);
      // A pickup date already in the past is not a date the form accepts any more.
      setPickup({ ...emptyPickup, ...saved.pickup, date: saved.pickup.date < todayIso() ? todayIso() : saved.pickup.date });
      setPickupLocation(saved.pickupLocation);
      setPartnerId(saved.partnerId);
      setDestinationCountry(saved.destinationCountry);
      setRateProviderId(saved.rateProviderId);
      setDestination(saved.destination);
      setSubmissionKey(saved.submissionKey);
    },
    { enabled: results === null },
  );

  /** Back to an empty booking, ready for the next customer. */
  function startOver() {
    draft.clear();
    setResults(null);
    setCustomer(null);
    setTab("existing");
    setSearch("");
    setNewCustomer({ name: "", phone: "", email: "" });
    setNewCustomerError(null);
    setPickup({ ...emptyPickup, date: todayIso() });
    setPickupLocation(null);
    setIsResolvingLink(false);
    setLinkNote(null);
    setPartnerId(null);
    setDestinationCountry("");
    setCarriers(null);
    setCarriersFailed(false);
    setRateProviderId("");
    setDestination({ postalCode: "", city: "", state: "" });
    setErrors({});
    setSubmitError(null);
    setSubmissionKey(crypto.randomUUID());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    apiClient
      .get<CustomerDto[]>("/customers")
      .then(setCustomers)
      .catch(() => showToast({ variant: "error", title: "Could not load customers", description: "Refresh the page to try again." }))
      .finally(() => setCustomersLoading(false));
  }, [showToast]);

  useEffect(() => {
    apiClient
      .get<CountryDto[]>("/countries")
      .then((all) => setCountries(all.filter((c) => c.isActive)))
      .catch(() => setCountries([]));
  }, []);

  // The carriers for the chosen country; a carrier picked for another country is dropped.
  useEffect(() => {
    if (!destinationCountry) return;
    let cancelled = false;
    apiClient
      .get<{ id: string; name: string }[]>(
        `/admin/pickup-requests/carriers?country=${encodeURIComponent(destinationCountry)}`,
      )
      .then((list) => {
        if (cancelled) return;
        setCarriers(list);
        setCarriersFailed(false);
        setRateProviderId((current) => (list.some((c) => c.id === current) ? current : list.length === 1 ? list[0].id : ""));
      })
      .catch(() => {
        if (!cancelled) setCarriersFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [destinationCountry]);

  function chooseCountry(name: string) {
    setDestinationCountry(name);
    setCarriers(null);
    setCarriersFailed(false);
  }

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q),
    );
  }, [customers, search]);

  async function selectCustomer(selected: CustomerDto) {
    setCustomer(selected);
    setPickup({
      ...emptyPickup,
      contactName: selected.name,
      contactPhone: selected.phone,
      contactAltPhone: selected.alternatePhone ?? "",
    });
    setPickupLocation(null);
    setSavedPickups([]);
    const book = await apiClient
      .get<AddressBookDto>(`/customers/${selected.id}/address-book`)
      .catch(() => null);
    if (!book) return;
    setSavedPickups(book.pickupAddresses ?? []);
    if (book.lastPickup) applySavedPickup(book.lastPickup);
  }

  /** A saved pickup location, picked from the list or the suggestions: every field follows. */
  function applySavedPickup(a: SavedPickupAddressDto) {
    setPickup((p) => ({
      ...p,
      contactName: a.contactName,
      contactPhone: a.contactPhone,
      contactAltPhone: a.contactAltPhone ?? "",
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 ?? "",
      city: a.city,
      state: a.state,
      postalCode: a.postalCode,
    }));
    setPickupLocation(a.latitude != null && a.longitude != null ? { lat: a.latitude, lng: a.longitude } : null);
  }

  /** Saved locations matching a name, phone, address, city or PIN being typed. */
  const matchSavedPickups = (q: string) => {
    const t = q.trim().toLowerCase();
    return savedPickups.filter((a) =>
      [a.contactName, a.contactPhone, a.addressLine1, a.addressLine2, a.city, a.postalCode].some((v) =>
        (v ?? "").toLowerCase().includes(t),
      ),
    );
  };
  const pickupCells = (a: SavedPickupAddressDto) => [a.contactName, a.contactPhone, a.postalCode, a.city, a.addressLine1, a.addressLine2];

  async function createCustomer() {
    if (!newCustomer.name.trim()) return setNewCustomerError("Enter the customer's name.");
    if (!isValidE164(newCustomer.phone)) {
      return setNewCustomerError("Enter a valid phone number.");
    }
    setNewCustomerError(null);
    setIsCreatingCustomer(true);
    try {
      const created = await apiClient.post<CustomerDto>("/customers", {
        name: newCustomer.name.trim(),
        phone: newCustomer.phone,
        email: newCustomer.email.trim() || undefined,
        consentSource: "staff_entry",
      });
      setCustomers((all) => [created, ...all]);
      await selectCustomer(created);
    } catch (err) {
      setNewCustomerError(errorMessage(err, "Couldn't create the customer."));
    } finally {
      setIsCreatingCustomer(false);
    }
  }

  const setPickupField = (key: keyof PickupForm) => (v: string) => setPickup((p) => ({ ...p, [key]: v }));

  function applyPicked(picked: PickedAddress) {
    setPickup((p) => ({
      ...p,
      addressLine1: p.addressLine1 || picked.addressLine1,
      city: picked.city || p.city,
      state: picked.state || p.state,
      postalCode: /^\d{6}$/.test(picked.postalCode) ? picked.postalCode : p.postalCode,
    }));
    if (picked.latitude != null && picked.longitude != null) {
      setPickupLocation({ lat: picked.latitude, lng: picked.longitude });
    }
  }

  // Reads the link into a pin: on "Use link", and on its own once a pasted link looks complete.
  // The map then jumps to the spot and snaps the pin to the building's entrance.
  const mapsUrl = pickup.mapsUrl.trim();
  const linkSeq = useRef(0);
  const resolveLink = useCallback(async (url: string) => {
    if (!url) return;
    const seq = ++linkSeq.current;
    setIsResolvingLink(true);
    setLinkNote(null);
    try {
      const res = await apiClient.post<ResolvedMapsUrlDto>("/admin/pickup-requests/resolve-maps-url", { url });
      if (seq !== linkSeq.current) return;
      if (res.latitude != null && res.longitude != null) {
        setPickupLocation({ lat: res.latitude, lng: res.longitude });
        setLinkNote(`Pin set from the link: ${res.latitude.toFixed(6)}, ${res.longitude.toFixed(6)}`);
      } else {
        setLinkNote("No location in this link. It is saved, and the partner can open it to navigate.");
      }
    } catch {
      if (seq === linkSeq.current) {
        setLinkNote("Couldn't read that link right now. It will still be saved for the partner.");
      }
    } finally {
      if (seq === linkSeq.current) setIsResolvingLink(false);
    }
  }, []);
  useEffect(() => {
    if (!MAPS_LINK.test(mapsUrl)) return;
    const timer = setTimeout(() => void resolveLink(mapsUrl), 400);
    return () => clearTimeout(timer);
  }, [mapsUrl, resolveLink]);

  const fetchSpots = (at: { lat: number; lng: number }) =>
    apiClient.get<PickupSpotsDto>(`/admin/pickup-requests/pickup-spots?latitude=${at.lat}&longitude=${at.lng}`);

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!isDropOff) validatePickup(next);
    if (!destinationCountry) next.destinationCountry = "Choose the destination country.";
    else if (carriers && carriers.length > 0 && !rateProviderId) {
      next.carrier = `Choose the carrier for ${destinationCountry}.`;
    }

    setErrors(next);
    const ok = Object.keys(next).length === 0;
    if (!ok) {
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
        first?.scrollIntoView({ behavior: "smooth", block: "center" });
        first?.focus({ preventScroll: true });
      });
    }
    return ok;
  }

  // Where, when and who collects: none of it applies to a parcel the customer brings in.
  function validatePickup(next: Record<string, string>) {
    const required: [keyof PickupForm, string][] = [
      ["contactName", "Enter the pickup contact's name."],
      ["contactPhone", "Enter the pickup contact's phone."],
      ["addressLine1", "Enter the pickup address."],
      ["city", "Enter the city."],
      ["state", "Enter the state."],
      ["postalCode", "Enter the PIN code."],
      ["date", "Choose a pickup date."],
    ];
    for (const [key, message] of required) if (!pickup[key].trim()) next[key] = message;
    if (pickup.postalCode.trim() && !/^\d{6}$/.test(pickup.postalCode.trim())) {
      next.postalCode = "An Indian PIN code is 6 digits.";
    }
    if (pickup.mapsUrl.trim() && !/^https:\/\//.test(pickup.mapsUrl.trim())) {
      next.mapsUrl = "Paste the full https:// Google Maps link.";
    }
    if (!partnerId) next.partner = "Choose who collects this pickup.";
  }

  async function handleSubmit(e: React.SubmitEvent) {
    e.preventDefault();
    if (!customer || !validate() || (!isDropOff && !partnerId)) return;
    setSubmitError(null);
    setIsSubmitting(true);
    const where = isDropOff
      ? { dropAtWarehouse: true }
      : {
          partnerId,
          pickup: {
            pickupContactName: pickup.contactName.trim(),
            pickupContactPhone: pickup.contactPhone.trim(),
            pickupContactAltPhone: pickup.contactAltPhone.trim() || undefined,
            pickupAddressLine1: pickup.addressLine1.trim(),
            pickupAddressLine2: pickup.addressLine2.trim() || undefined,
            pickupCity: pickup.city.trim(),
            pickupState: pickup.state.trim(),
            pickupPostalCode: pickup.postalCode.trim(),
            ...(pickupLocation
              ? { pickupLatitude: pickupLocation.lat, pickupLongitude: pickupLocation.lng }
              : {}),
            pickupMapsUrl: pickup.mapsUrl.trim() || undefined,
            pickupDate: pickup.date,
            pickupTimeSlot: pickup.timeSlot,
            pickupInstructions: pickup.instructions.trim() || undefined,
          },
        };
    const body = {
      customerId: customer.id,
      submissionKey,
      ...where,
      destinationCountry,
      rateProviderId: rateProviderId || undefined,
      ...(destination.postalCode.trim()
        ? {
            destinationPostalCode: destination.postalCode.trim(),
            destinationCity: destination.city || undefined,
            destinationState: destination.state || undefined,
          }
        : {}),
      // No orders: whoever weighs it (partner at the door, staff at the counter) takes the
      // recipient, boxes and contents, and the price follows from the carrier's rates.
    };
    try {
      const created = await apiClient.post<B2bOrderResultDto[]>(
        "/admin/pickup-requests",
        body,
      );
      setResults(created);
      draft.clear();
      showToast(
        isDropOff
          ? {
              variant: "success",
              title: "Warehouse drop-off booked",
              description: "Weigh it at the counter when the customer brings it in.",
            }
          : {
              variant: "success",
              title: "Pickup booked and assigned",
              description: "The partner takes the parcel and recipient details at the door.",
            },
      );
    } catch (err) {
      setSubmitError(errorMessage(err, "Couldn't book this order. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  const field = (key: keyof PickupForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`pickup-${key}`}>{label}</Label>
      <Input
        id={`pickup-${key}`}
        value={pickup[key]}
        onChange={(e) => setPickupField(key)(e.target.value)}
        error={Boolean(errors[key])}
        {...props}
      />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10" data-draft="managed">
      <Link
        href="/admin/orders"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to orders
      </Link>
      <div>
        <h1 className="text-xl font-semibold text-foreground">New Order</h1>
        <p className="text-sm text-muted-foreground">
          Book a pickup for a partner to collect, or a drop-off the customer brings to the warehouse.
        </p>
      </div>

      {!customer && (
        <Card>
          <CardContent className="space-y-4 pt-5">
            <SegmentedControl
              ariaLabel="Customer type"
              options={[
                { value: "existing", label: "Existing customer" },
                { value: "new", label: "New customer" },
              ]}
              value={tab}
              onChange={setTab}
            />

            {tab === "existing" ? (
              <div className="space-y-3">
                <SearchInput
                  placeholder="Search by name, phone, or email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search customers"
                />
                {customersLoading ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">Loading customers…</p>
                ) : filteredCustomers.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No customers match. Use the New customer tab instead.
                  </p>
                ) : (
                  <div className="max-h-96 space-y-1 overflow-y-auto rounded-md border border-border p-1.5">
                    {filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => selectCustomer(c)}
                        className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-foreground hover:bg-muted"
                      >
                        <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="flex-1">
                          <span className="block font-medium">{c.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {c.phone}
                            {c.email ? ` · ${c.email}` : ""}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-name">Name</Label>
                    <Input
                      id="new-name"
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer((c) => ({ ...c, name: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-phone">Phone</Label>
                    <PhoneInput
                      id="new-phone"
                      value={newCustomer.phone}
                      onChange={(phone) => setNewCustomer((c) => ({ ...c, phone }))}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-email">Email (optional)</Label>
                  <Input
                    id="new-email"
                    type="email"
                    value={newCustomer.email}
                    onChange={(e) => setNewCustomer((c) => ({ ...c, email: e.target.value }))}
                  />
                </div>
                {newCustomerError && <FieldError>{newCustomerError}</FieldError>}
                <Button type="button" onClick={createCustomer} isLoading={isCreatingCustomer}>
                  Create customer &amp; continue
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {customer && results && (
        <Card>
          <CardHeader>
            <CardTitle>Booked</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {results.map((r) => (
              <div
                key={r.index}
                className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"
              >
                {r.status === "BOOKED" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                ) : (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                )}
                <div className="flex-1">
                  <p className="font-medium text-foreground">
                    {r.destinationCountry
                      ? `${r.recipientName || "Recipient added at pickup"} · ${r.destinationCountry}`
                      : `Pickup for ${customer.name}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isDropOff && r.status === "BOOKED"
                      ? r.carrier
                        ? `${r.carrier}: waiting at the warehouse. The price follows from what you weigh at the counter.`
                        : "Waiting at the warehouse. Take the parcel details and agree the price at the counter."
                      : r.status === "BOOKED" && r.price === null
                      ? r.carrier
                        ? `${r.carrier}: assigned to the partner. The price follows from what they weigh at the door.`
                        : "Assigned to the partner. They take the parcel details and agree the price at the door."
                      : r.status === "BOOKED"
                      ? `${r.carrier ?? "Manually priced"} · ${r.currency} ${Math.round(
                          r.price ?? 0,
                        ).toLocaleString("en-IN")}: assigned to the partner.`
                      : "No rate covers this route and no price was given. Price it from Quote Requests."}
                  </p>
                </div>
                {r.pickupRequestId && (
                  <Link
                    href={`/admin/${isDropOff ? "warehouse-dropoffs" : "pickup-requests"}/${r.pickupRequestId}`}
                    className="shrink-0 text-xs font-medium text-primary hover:underline"
                  >
                    Open
                  </Link>
                )}
              </div>
            ))}
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={() => router.push(isDropOff ? "/admin/warehouse-dropoffs" : "/admin/pickup-requests")}
              >
                {isDropOff ? "Go to warehouse drop-offs" : "Go to pickup requests"}
              </Button>
              <Button type="button" variant="secondary" onClick={startOver}>
                Book another
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {customer && !results && (
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-4 py-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Customer</p>
              <p className="font-medium text-foreground">
                {customer.name} · {customer.phone}
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCustomer(null)}>
              Change
            </Button>
          </div>

          <div className="space-y-1.5">
            <p id="handover-label" className="text-sm font-medium text-foreground">
              How the parcel reaches us
            </p>
            <div role="radiogroup" aria-labelledby="handover-label" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { value: "pickup", label: "Pickup from an address", hint: "A partner collects it", Icon: Truck },
                  { value: "dropoff", label: "Warehouse drop-off", hint: "The customer brings it in", Icon: Warehouse },
                ] as const
              ).map(({ value, label, hint, Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={handover === value}
                  onClick={() => {
                    setHandover(value);
                    setErrors({});
                  }}
                  className={cn(
                    "flex min-h-14 items-center gap-3 rounded-lg border px-4 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]",
                    handover === value ? "border-primary bg-primary/10" : "border-border hover:bg-muted",
                  )}
                >
                  <Icon
                    className={cn("h-4 w-4 shrink-0", handover === value ? "text-primary" : "text-muted-foreground")}
                    aria-hidden
                  />
                  <span>
                    <span className="block text-sm font-medium text-foreground">{label}</span>
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {!isDropOff && (
          <Card>
            <CardHeader>
              <CardTitle>Pickup from</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {savedPickups.length > 0 && (
                // Every place this customer has been collected from; picking one fills the card.
                <div className="space-y-1.5">
                  <Label htmlFor="saved-pickups">
                    Saved pickup locations <span className="font-normal text-muted-foreground">({savedPickups.length})</span>
                  </Label>
                  <NativeSelect
                    id="saved-pickups"
                    searchable
                    searchPlaceholder="Search name, address or PIN"
                    value=""
                    onChange={(e) => {
                      const picked = savedPickups[Number(e.target.value)];
                      if (picked) applySavedPickup(picked);
                    }}
                  >
                    <option value="">Fill from a place they have shipped from…</option>
                    {savedPickups.map((a, i) => (
                      <option key={i} value={String(i)}>
                        {pickupCells(a).filter(Boolean).join(" | ")}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <SuggestionList<SavedPickupAddressDto>
                inputId="pickup-contactName"
                query={pickup.contactName}
                minChars={1}
                search={matchSavedPickups}
                cells={pickupCells}
                onPick={applySavedPickup}
              />
              <SuggestionList<SavedPickupAddressDto>
                inputId="pickup-addressLine1"
                query={pickup.addressLine1}
                minChars={2}
                search={matchSavedPickups}
                cells={pickupCells}
                onPick={applySavedPickup}
              />
              <div className="grid gap-4 sm:grid-cols-3">
                {field("contactName", "Contact name")}
                <div className="space-y-1.5">
                  <Label htmlFor="pickup-contactPhone">Contact phone</Label>
                  <Input
                    id="pickup-contactPhone"
                    type="tel"
                    value={pickup.contactPhone}
                    onChange={(e) => setPickupField("contactPhone")(e.target.value)}
                    error={Boolean(errors.contactPhone)}
                  />
                  {errors.contactPhone && <FieldError>{errors.contactPhone}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pickup-contactAltPhone">Alternate phone (optional)</Label>
                  <Input
                    id="pickup-contactAltPhone"
                    type="tel"
                    value={pickup.contactAltPhone}
                    onChange={(e) => setPickupField("contactAltPhone")(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pickup-mapsUrl">Google Maps link</Label>
                <div className="flex gap-2">
                  <Input
                    id="pickup-mapsUrl"
                    type="url"
                    inputMode="url"
                    placeholder="https://maps.app.goo.gl/…"
                    value={pickup.mapsUrl}
                    onChange={(e) => setPickupField("mapsUrl")(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void resolveLink(mapsUrl);
                      }
                    }}
                    error={Boolean(errors.mapsUrl)}
                    aria-describedby="pickup-mapsUrl-note"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void resolveLink(mapsUrl)}
                    isLoading={isResolvingLink}
                    disabled={!mapsUrl}
                  >
                    <Link2 className="h-4 w-4" aria-hidden /> Use link
                  </Button>
                </div>
                {errors.mapsUrl && <FieldError>{errors.mapsUrl}</FieldError>}
                <p id="pickup-mapsUrl-note" className="text-xs text-muted-foreground" aria-live="polite">
                  {isResolvingLink ? "Reading the link…" : linkNote}
                </p>
              </div>

              {googleMapsEnabled() && (
                <MapPinField value={pickupLocation} onChange={applyPicked} fetchSpots={fetchSpots} />
              )}

              {field("addressLine1", "Address line 1 (house / flat, street)")}
              {field("addressLine2", "Address line 2 / landmark (optional)")}
              <div className="grid gap-4 sm:grid-cols-3">
                {field("city", "City")}
                {field("state", "State")}
                <div className="space-y-1.5">
                  <Label htmlFor="pickup-postalCode">PIN code</Label>
                  <PincodeInput
                    id="pickup-postalCode"
                    value={pickup.postalCode}
                    onChange={setPickupField("postalCode")}
                    onResolved={({ city, district, state }) =>
                      setPickup((p) => ({ ...p, city: city || district || p.city, state: state || p.state }))
                    }
                    error={Boolean(errors.postalCode)}
                  />
                  {errors.postalCode && <FieldError>{errors.postalCode}</FieldError>}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pickup-date">Pickup date</Label>
                  <DateField
                    id="pickup-date"
                    title="Pickup date"
                    min={todayIso()}
                    value={pickup.date}
                    onChange={setPickupField("date")}
                    error={Boolean(errors.date)}
                  />
                  {errors.date && <FieldError>{errors.date}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pickup-slot">Time slot</Label>
                  <NativeSelect
                    id="pickup-slot"
                    value={pickup.timeSlot}
                    onChange={(e) => setPickupField("timeSlot")(e.target.value)}
                  >
                    {TIME_SLOTS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              {field("instructions", "Instructions for the partner (optional)")}
            </CardContent>
          </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Ship to</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="destination-postal">Recipient&apos;s postal / ZIP code (optional)</Label>
                <PostalCodeInput
                  id="destination-postal"
                  value={destination.postalCode}
                  onChange={(postalCode) => setDestination((d) => ({ ...d, postalCode }))}
                  country={destinationCountry}
                  canChooseCountry
                  onResolved={(place) => {
                    setDestination((d) => ({
                      ...d,
                      city: place.city || place.district || "",
                      state: place.state || "",
                    }));
                    if (place.countryName !== destinationCountry) chooseCountry(place.countryName);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  Fills in the country below. The full address is taken {isDropOff ? "at the counter" : "at the door"}.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="destination-country">Destination country</Label>
                <NativeSelect
                  id="destination-country"
                  searchable
                  searchPlaceholder="Search countries"
                  rank={(q) => searchCountries(countries, q).map((c) => c.name)}
                  value={destinationCountry}
                  onChange={(e) => chooseCountry(e.target.value)}
                  aria-invalid={Boolean(errors.destinationCountry)}
                >
                  <option value="">Select a country…</option>
                  {countries.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                {errors.destinationCountry && <FieldError>{errors.destinationCountry}</FieldError>}
              </div>

              {destinationCountry && (
                <div className="space-y-1.5" aria-invalid={Boolean(errors.carrier)} tabIndex={-1}>
                  <p id="carrier-label" className="text-sm font-medium text-foreground">
                    Carrier
                  </p>
                  {carriersFailed ? (
                    <p className="text-sm text-danger">Couldn&apos;t load the carriers. Choose the country again.</p>
                  ) : carriers === null ? (
                    <p className="text-sm text-muted-foreground">Loading carriers…</p>
                  ) : carriers.length === 0 ? (
                    <p className="text-sm text-warning">
                      No carrier has a rate card for {destinationCountry}. The price is agreed{" "}
                      {isDropOff ? "at the counter" : "at the door"}.
                    </p>
                  ) : (
                    <div role="radiogroup" aria-labelledby="carrier-label" className="flex flex-wrap gap-2">
                      {carriers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          role="radio"
                          aria-checked={rateProviderId === c.id}
                          onClick={() => setRateProviderId(c.id)}
                          className={cn(
                            "min-h-10 rounded-lg border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            rateProviderId === c.id
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-foreground hover:bg-muted",
                          )}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {errors.carrier && <FieldError>{errors.carrier}</FieldError>}
                  <p className="text-xs text-muted-foreground">
                    Only carriers that ship to this country are listed. The parcel is weighed{" "}
                    {isDropOff ? "at the counter" : "at the door"} and the price comes from this carrier&apos;s rates.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {!isDropOff && (
          <Card>
            <CardHeader>
              <CardTitle>Assign pickup partner</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2" aria-invalid={Boolean(errors.partner)} tabIndex={-1}>
              {!pickupLocation && (
                <p className="text-xs text-muted-foreground">
                  Set the pickup pin (map or Google Maps link) to sort partners by distance.
                </p>
              )}
              <PartnerPicker value={partnerId} onChange={setPartnerId} pickup={pickupLocation} />
              {errors.partner && <FieldError>{errors.partner}</FieldError>}
            </CardContent>
          </Card>
          )}

          {submitError && <FieldError>{submitError}</FieldError>}
          <Button type="submit" size="lg" className="w-full" isLoading={isSubmitting}>
            {isDropOff ? "Book warehouse drop-off" : <>Book pickup &amp; assign partner</>}
          </Button>
        </form>
      )}
    </div>
  );
}
