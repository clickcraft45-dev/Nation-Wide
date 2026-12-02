"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ClipboardList,
  MapPin,
  PackageCheck,
  UserCog,
  Wallet,
} from "lucide-react";
import type {
  PickupPartnerDto,
  PickupRequestDto,
  PickupRequestStatusCode,
} from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils/format-date-time";
import { cn } from "@/lib/utils/cn";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SearchInput } from "@/components/ui/search-input";
import { StatCard } from "@/components/ui/stat-card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/page-state";
import { PickupRequestStatusBadge } from "@/components/ui/status-badge";
import { PICKUP_SLOT_LABELS } from "@/components/pickup-requests/reschedule-dialog";
import { LegacyPickups } from "@/components/pickups/legacy-pickups";

// ponytail: built from the two admin list endpoints the partner profile page already uses. A
// few dozen partners and the pickup-request list fit in one fetch each; move the per-partner
// sums server-side when that list stops fitting.

/** Picks up new assignments and collections without a reload. */
const REFRESH_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** On the partner's plate: assigned and not yet finished. */
const OPEN_STATUSES: PickupRequestStatusCode[] = [
  "ASSIGNED",
  "SCHEDULED",
  "OUT_FOR_PICKUP",
  "VERIFICATION_PENDING",
];

type View = "partners" | "legacy";
type Period = "today" | "7d" | "30d" | "all";

const PERIOD_LABEL: Record<Period, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
};

function money(value: number): string {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

/** Today's date in India as YYYY-MM-DD, whatever the device clock's zone. */
function todayInIndia(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function periodStart(period: Period): number | null {
  if (period === "all") return null;
  if (period === "today") return new Date(`${todayInIndia()}T00:00:00+05:30`).getTime();
  return Date.now() - (period === "7d" ? 7 : 30) * DAY_MS;
}

function since(iso: string | null, start: number | null): boolean {
  if (!iso) return false;
  return start === null || new Date(iso).getTime() >= start;
}

/** "4 min ago", "3 h ago", "2 days ago". */
function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function slotLabel(slot: string | null): string | null {
  if (!slot) return null;
  return PICKUP_SLOT_LABELS[slot as keyof typeof PICKUP_SLOT_LABELS] ?? slot;
}

function methodLabel(method: string | null): string {
  if (!method) return "";
  if (method === "UPI") return "UPI";
  return method.charAt(0) + method.slice(1).toLowerCase().replace(/_/g, " ");
}

interface PartnerRow {
  partner: PickupPartnerDto;
  /** Open ones first, then the period's history, newest first. */
  pickups: PickupRequestDto[];
  open: number;
  dueToday: number;
  completed: number;
  orders: number;
  collected: number;
  payLater: number;
  rejected: number;
}

export default function AdminPickupsPage() {
  const [view, setView] = useState<View>("partners");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Pickup partners</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Every pickup partner with the pickups on their plate, the orders they generated and
            the money they collected at the door.
          </p>
        </div>
        <div className="w-full sm:w-auto">
          <SegmentedControl
            ariaLabel="What to show"
            options={[
              { value: "partners", label: "Partners" },
              { value: "legacy", label: "Legacy records" },
            ]}
            value={view}
            onChange={setView}
          />
        </div>
      </div>

      {view === "partners" ? <PartnerActivity /> : <LegacyPickups />}
    </div>
  );
}

function PartnerActivity() {
  const [partners, setPartners] = useState<PickupPartnerDto[]>([]);
  const [requests, setRequests] = useState<PickupRequestDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("today");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function load() {
    Promise.all([
      apiClient.get<PickupPartnerDto[]>("/admin/pickup-partners"),
      apiClient.get<PickupRequestDto[]>("/admin/pickup-requests"),
    ])
      .then(([p, r]) => {
        setPartners(p);
        setRequests(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err, "Failed to load pickup partners.")))
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // isLoading starts true; load() only sets state once the fetch settles.
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const today = todayInIndia();

  const rows = useMemo<PartnerRow[]>(() => {
    const start = periodStart(period);
    const byPartner = new Map<string, PickupRequestDto[]>();
    for (const r of requests) {
      if (!r.assignedPartnerId) continue;
      byPartner.set(r.assignedPartnerId, [...(byPartner.get(r.assignedPartnerId) ?? []), r]);
    }

    return partners.map((partner) => {
      const mine = byPartner.get(partner.id) ?? [];
      const isOpen = (r: PickupRequestDto) => OPEN_STATUSES.includes(r.status);
      const finishedAt = (r: PickupRequestDto) => r.verifiedAt ?? r.updatedAt;
      const completed = mine.filter((r) => r.status === "COMPLETED" && since(finishedAt(r), start));
      const collections = mine.filter((r) => r.collectedAmount !== null && since(r.paymentCollectedAt, start));
      const inPeriod = mine.filter(
        (r) => !isOpen(r) && (since(r.assignedAt, start) || since(finishedAt(r), start)),
      );
      const open = mine.filter(isOpen);
      const newest = (a: PickupRequestDto, b: PickupRequestDto) =>
        (b.assignedAt ?? b.createdAt).localeCompare(a.assignedAt ?? a.createdAt);

      return {
        partner,
        pickups: [...open.sort(newest), ...inPeriod.sort(newest)],
        open: open.length,
        dueToday: open.filter((r) => r.pickupDate?.slice(0, 10) === today).length,
        completed: completed.length,
        orders: completed.filter((r) => r.orderId).length,
        collected: collections.reduce((sum, r) => sum + (r.collectedAmount ?? 0), 0),
        payLater: mine.filter((r) => since(r.paymentDeferredAt, start)).length,
        rejected: mine.filter((r) => r.status === "REJECTED" && since(r.updatedAt, start)).length,
      };
    });
  }, [partners, requests, period, today]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = q
      ? rows.filter(({ partner: p }) =>
          [p.name, p.email, p.phone, p.alternatePhone].some((v) => v?.toLowerCase().includes(q)),
        )
      : rows;
    // Active partners with the most on their plate first; inactive ones at the bottom.
    return [...matches].sort(
      (a, b) =>
        Number(b.partner.isActive) - Number(a.partner.isActive) ||
        b.open - a.open ||
        b.completed - a.completed ||
        (a.partner.name ?? a.partner.email).localeCompare(b.partner.name ?? b.partner.email),
    );
  }, [rows, search]);

  const totals = useMemo(
    () => ({
      active: partners.filter((p) => p.isActive).length,
      open: rows.reduce((sum, r) => sum + r.open, 0),
      completed: rows.reduce((sum, r) => sum + r.completed, 0),
      orders: rows.reduce((sum, r) => sum + r.orders, 0),
      collected: rows.reduce((sum, r) => sum + r.collected, 0),
      unassigned: requests.filter((r) => r.status === "PENDING_ASSIGNMENT" && !r.dropAtWarehouse)
        .length,
    }),
    [partners, rows, requests],
  );

  function toggle(id: string) {
    setExpanded((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (isLoading) return <TableSkeleton columns={7} rows={6} />;
  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          setIsLoading(true);
          load();
        }}
      />
    );
  }
  if (partners.length === 0) {
    return (
      <EmptyState
        icon={<UserCog className="h-8 w-8" aria-hidden />}
        title="No pickup partners yet"
        description="Add one under People so pickups can be assigned."
      />
    );
  }

  const periodText = PERIOD_LABEL[period].toLowerCase();

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Active partners"
          value={`${totals.active} of ${partners.length}`}
          icon={UserCog}
        />
        <StatCard
          label="Pickups open now"
          value={totals.open}
          icon={ClipboardList}
          caption={
            totals.unassigned > 0 ? (
              <Link href="/admin/pickup-assignments" className="font-medium text-warning underline">
                {totals.unassigned} waiting to be assigned
              </Link>
            ) : (
              "None waiting to be assigned"
            )
          }
        />
        <StatCard
          label={`Completed, ${periodText}`}
          value={totals.completed}
          icon={PackageCheck}
          caption={`${totals.orders} order${totals.orders === 1 ? "" : "s"} generated`}
        />
        <StatCard
          label={`Collected at the door, ${periodText}`}
          value={money(totals.collected)}
          icon={Wallet}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="sm:w-[28rem]">
          <SegmentedControl
            ariaLabel="Period"
            options={(Object.keys(PERIOD_LABEL) as Period[]).map((p) => ({
              value: p,
              label: PERIOD_LABEL[p],
            }))}
            value={period}
            onChange={setPeriod}
          />
        </div>
        <div className="sm:w-72">
          <label htmlFor="partner-search" className="sr-only">
            Search partners
          </label>
          <SearchInput
            id="partner-search"
            placeholder="Search by name or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<UserCog className="h-8 w-8" aria-hidden />}
          title="No partner matches that search"
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Partner</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Open now</TableHead>
              <TableHead className="text-right">Due today</TableHead>
              <TableHead className="text-right">Completed</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead className="text-right">Collected</TableHead>
              <TableHead>
                <span className="sr-only">Details</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((row) => {
              const p = row.partner;
              const isOpen = expanded.has(p.id);
              const detailsId = `partner-pickups-${p.id}`;
              const name = p.name ?? p.email;
              return (
                <Fragment key={p.id}>
                  <TableRow
                    href={`/admin/pickup-partners/${p.id}`}
                    className={cn(!p.isActive && "text-muted-foreground")}
                  >
                    <TableCell>
                      <span className="font-medium text-foreground">{name}</span>
                      <p className="text-xs text-muted-foreground">
                        {[p.phone, p.alternatePhone].filter(Boolean).join(" / ") || p.email}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={p.isActive ? "success" : "neutral"}>
                        {p.isActive ? "Active" : "Inactive"}
                      </Badge>
                      {p.locationUpdatedAt && p.lastLatitude != null && p.lastLongitude != null ? (
                        <a
                          href={`https://www.google.com/maps?q=${p.lastLatitude},${p.lastLongitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                          title={formatDateTime(p.locationUpdatedAt)}
                        >
                          <MapPin className="h-3 w-3" aria-hidden />
                          Seen {ago(p.locationUpdatedAt)}
                        </a>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground">Location not shared</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{row.open}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.dueToday}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.completed}
                      {row.rejected > 0 && (
                        <p className="text-xs text-muted-foreground">{row.rejected} refused</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.orders}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(row.collected)}
                      {row.payLater > 0 && (
                        <p className="text-xs text-warning">{row.payLater} pay later</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <button
                        type="button"
                        onClick={() => toggle(p.id)}
                        aria-expanded={isOpen}
                        aria-controls={detailsId}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted"
                      >
                        {row.pickups.length} pickup{row.pickups.length === 1 ? "" : "s"}
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 transition-transform motion-reduce:transition-none",
                            isOpen && "rotate-180",
                          )}
                          aria-hidden
                        />
                      </button>
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <tr id={detailsId}>
                      <td colSpan={8} className="bg-white/40 px-4 pb-4 pt-1">
                        <PartnerPickups row={row} periodText={periodText} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function PartnerPickups({ row, periodText }: { row: PartnerRow; periodText: string }) {
  const p = row.partner;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
        <span>
          Open pickups, then everything finished {periodText === "all time" ? "so far" : periodText}.
          {p.email && ` ${p.email}.`} Partner since {formatDateTime(p.createdAt)}.
        </span>
        <Link
          href={`/admin/pickup-partners/${p.id}`}
          className="font-medium text-foreground underline"
        >
          Full profile
        </Link>
      </div>
      {row.pickups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          Nothing open and nothing finished {periodText === "all time" ? "yet" : periodText}.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-white/70">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Pickup</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Parcel</th>
                <th className="px-3 py-2">Payment</th>
                <th className="px-3 py-2">Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {row.pickups.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-3 py-2">
                    <Link
                      href={`/admin/pickup-requests/${r.id}`}
                      className="font-medium text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                      {r.customerName}
                    </Link>
                    <p className="text-xs text-muted-foreground">{r.pickupContactPhone}</p>
                  </td>
                  <td className="max-w-64 px-3 py-2">
                    <p className="truncate text-foreground" title={`${r.pickupAddressLine1}, ${r.pickupCity}`}>
                      {r.dropAtWarehouse ? "Warehouse drop-off" : `${r.pickupAddressLine1}, ${r.pickupCity}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[r.pickupDate?.slice(0, 10) ?? "No date", slotLabel(r.pickupTimeSlot)]
                        .filter(Boolean)
                        .join(" · ")}
                      {r.destCountry && ` · to ${r.destCountry}`}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <PickupRequestStatusBadge status={r.status} />
                    {r.status === "REJECTED" && r.rejectionReason && (
                      <p className="mt-1 max-w-48 truncate text-xs text-muted-foreground" title={r.rejectionReason}>
                        {r.rejectionReason}
                      </p>
                    )}
                    {r.status === "ASSIGNED" && (
                      <p className="mt-1 text-xs text-warning">Not accepted yet</p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {r.verifiedWeightKg != null
                      ? `${r.verifiedWeightKg} kg verified`
                      : r.estimatedWeightKg > 0
                        ? `${r.estimatedWeightKg} kg booked`
                        : "Weighed at the door"}
                    <p className="text-xs">
                      {r.verifiedPrice != null
                        ? money(r.verifiedPrice)
                        : r.estimatedPrice > 0
                          ? `${money(r.estimatedPrice)} est.`
                          : ""}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.collectedAmount != null ? (
                      <>
                        <span className="font-medium tabular-nums">{money(r.collectedAmount)}</span>
                        <p className="text-xs text-muted-foreground">
                          {r.paymentSplits && r.paymentSplits.length > 1
                            ? "Split payment"
                            : methodLabel(r.paymentMethod)}
                          {r.paymentCollectedAt && ` · ${formatDateTime(r.paymentCollectedAt)}`}
                        </p>
                      </>
                    ) : r.paymentDeferredAt ? (
                      <>
                        <span className="text-warning">Pay later</span>
                        {r.paymentDueApprovedByAdminName && (
                          <p className="text-xs text-muted-foreground">
                            Approved by {r.paymentDueApprovedByAdminName}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Not collected</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.orderId ? (
                      <Link
                        href={`/admin/orders/${r.orderId}`}
                        className="font-mono text-xs text-foreground underline"
                      >
                        {r.orderId.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">None yet</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
