"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type {
  AddressBookDto,
  CountryDto,
  CustomerDto,
  ItemCatalogEntryDto,
  RateProviderDto,
  SavedRecipientDto,
} from "@nationwide/shared-types";
import { apiClient } from "@/lib/api-client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/lib/utils/use-debounced-value";

/*
 * The lookups behind the sheet's search buttons and suggestion lists, the way Xpresion offers
 * them next to Origin, Destination, Company name, Product, Vendor and Service.
 */

/** Origin codes Xpresion uses for the cities parcels leave from. */
export const ORIGIN_SUGGESTIONS: [string, string][] = [
  ["HYD", "HYDERABAD"],
  ["BOM", "MUMBAI"],
  ["DEL", "DELHI"],
  ["BLR", "BENGALURU"],
  ["MAA", "CHENNAI"],
  ["CCU", "KOLKATA"],
  ["AMD", "AHMEDABAD"],
  ["PNQ", "PUNE"],
  ["VTZ", "VISAKHAPATNAM"],
  ["VGA", "VIJAYAWADA"],
  ["COK", "KOCHI"],
  ["JAI", "JAIPUR"],
];

export const PRODUCT_SUGGESTIONS = ["SPX", "DOX", "NDOX"];
export const VENDOR_SUGGESTIONS = ["UPS", "DHL", "FEDEX", "ARAMEX", "DPD", "TNT", "SELF"];

interface Suggestions {
  countries: CountryDto[];
  services: string[];
  catalog: ItemCatalogEntryDto[];
}

let cache: Promise<Suggestions> | null = null;

/** Countries, the rate cards' service names and the item catalogue: fetched once per page load. */
export function useAwbSuggestions(): Suggestions {
  const [data, setData] = useState<Suggestions>({ countries: [], services: [], catalog: [] });
  useEffect(() => {
    let cancelled = false;
    cache ??= Promise.all([
      apiClient.get<CountryDto[]>("/countries").catch(() => [] as CountryDto[]),
      apiClient.get<RateProviderDto[]>("/admin/rate-providers").catch(() => [] as RateProviderDto[]),
      apiClient.get<ItemCatalogEntryDto[]>("/item-catalog").catch(() => [] as ItemCatalogEntryDto[]),
    ]).then(([countries, rates, catalog]) => ({
      countries: countries.filter((c) => c.isActive),
      services: [...new Set(rates.map((r) => r.name.trim().toUpperCase()).filter(Boolean))].sort(),
      catalog,
    }));
    cache.then((d) => {
      if (!cancelled) setData(d);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return data;
}

/** The search button beside a field: 44px to hit, labelled for screen readers. */
export function LookupButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-foreground text-background hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none"
    >
      <Search className="h-4 w-4" aria-hidden />
    </button>
  );
}

function PickList<T>({
  items,
  render,
  onPick,
  empty,
}: {
  items: T[];
  render: (item: T) => { key: string; title: string; detail: string };
  onPick: (item: T) => void;
  empty: string;
}) {
  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="max-h-80 space-y-1 overflow-y-auto overscroll-contain">
      {items.map((item) => {
        const r = render(item);
        return (
          <li key={r.key}>
            <button
              type="button"
              onClick={() => onPick(item)}
              className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="block text-sm font-medium text-foreground">{r.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Find a customer to ship as; their last pickup address comes with them. */
export function CustomerLookup({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (customer: CustomerDto, book: AddressBookDto | null) => void;
}) {
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query, 300);
  const [results, setResults] = useState<CustomerDto[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const q = new URLSearchParams({ page: "1", pageSize: "10" });
    if (debounced.trim()) q.set("search", debounced.trim());
    apiClient
      .get<CustomerDto[]>(`/customers?${q.toString()}`)
      .then((list) => {
        if (!cancelled) setResults(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, debounced]);

  async function pick(customer: CustomerDto) {
    const book = await apiClient.get<AddressBookDto>(`/customers/${customer.id}/address-book`).catch(() => null);
    onPick(customer, book);
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Find the shipper" description="Search customers by name, phone or email." className="max-w-lg">
        <SearchInput
          autoFocus
          placeholder="Name, phone or email…"
          aria-label="Search customers"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <PickList
          items={results}
          empty="No customer matches."
          onPick={pick}
          render={(c) => ({ key: c.id, title: c.name, detail: [c.phone, c.email].filter(Boolean).join(" · ") })}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The customer's saved recipients, to ship to someone they have sent to before. */
export function RecipientLookup({
  customerId,
  open,
  onClose,
  onPick,
}: {
  customerId: string | null;
  open: boolean;
  onClose: () => void;
  onPick: (recipient: SavedRecipientDto) => void;
}) {
  const [recipients, setRecipients] = useState<SavedRecipientDto[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open || !customerId) return;
    let cancelled = false;
    apiClient
      .get<AddressBookDto>(`/customers/${customerId}/address-book`)
      .then((book) => {
        if (!cancelled) setRecipients(book.recipients);
      })
      .catch(() => {
        if (!cancelled) setRecipients([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, customerId]);

  const q = query.trim().toLowerCase();
  const shown = (recipients ?? []).filter(
    (r) => !q || r.name.toLowerCase().includes(q) || r.city.toLowerCase().includes(q) || r.country.toLowerCase().includes(q),
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Find the consignee" description="Recipients this customer has shipped to before." className="max-w-lg">
        {!customerId ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Pick the shipper first: their saved recipients show here.</p>
        ) : (
          <>
            <SearchInput
              autoFocus
              placeholder="Name, city or country…"
              aria-label="Search saved recipients"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <PickList
              items={shown}
              empty={recipients === null ? "Loading…" : "No saved recipient matches."}
              onPick={(r) => {
                onPick(r);
                onClose();
              }}
              render={(r) => ({
                key: `${r.name}-${r.postalCode}-${r.country}`,
                title: r.name,
                detail: [r.addressLine1, r.city, r.postalCode, r.country].filter(Boolean).join(", "),
              })}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
