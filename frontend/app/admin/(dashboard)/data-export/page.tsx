"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { DataExportDatasetDto, DataExportGroup, DataExportSummaryDto } from "@nationwide/shared-types";
import { ApiError, apiClient, errorMessage } from "@/lib/api-client";
import { downloadBlob } from "@/lib/utils/download-blob";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/page-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { todayIso } from "@/components/ui/calendar";
import { DateRangeControl, lastDays, thisFinancialYear } from "@/components/analytics/date-range-control";

const GROUPS: DataExportGroup[] = ["Orders and shipping", "People", "Money", "Records"];
const PRESETS = [thisFinancialYear, lastDays(30), lastDays(90), { ...lastDays(365), label: "12 months" }];

type Period = "all" | "range";

/** The query string for the period: nothing for all time. */
function periodQuery(period: Period, from: string, to: string): string {
  return period === "range" ? `from=${from}&to=${to}` : "";
}

export default function AdminDataExportPage() {
  const { showToast } = useToast();
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState(() => thisFinancialYear.from());
  const [to, setTo] = useState(() => todayIso());
  const [datasets, setDatasets] = useState<DataExportDatasetDto[] | null>(null);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [isCounting, setIsCounting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);

  const query = periodQuery(period, from, to);

  useEffect(() => {
    let live = true;
    // Counting again for the new period; the old counts stay visible until the new ones arrive.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsCounting(true);
    apiClient
      .get<DataExportSummaryDto>(`/admin/data-export${query ? `?${query}` : ""}`)
      .then((res) => {
        if (!live) return;
        setDatasets(res.datasets);
        setSelected((prev) => prev ?? new Set(res.datasets.map((d) => d.key)));
        setError(null);
      })
      .catch((err) => live && setError(errorMessage(err, "Couldn't load the datasets.")))
      .finally(() => live && setIsCounting(false));
    return () => {
      live = false;
    };
  }, [query, attempt]);

  const chosen = useMemo(
    () => (datasets ?? []).filter((d) => selected?.has(d.key)),
    [datasets, selected],
  );
  const rowTotal = chosen.reduce((sum, d) => sum + d.count, 0);

  function toggle(keys: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }

  async function download() {
    if (!chosen.length) return;
    setIsDownloading(true);
    try {
      const keys = chosen.map((d) => d.key).join(",");
      const { blob } = await apiClient.getBlob(
        `/admin/data-export/download?datasets=${keys}${query ? `&${query}` : ""}`,
      );
      if (blob.size === 0) throw new ApiError(500, "Empty workbook");
      const span = period === "range" ? `${from}-to-${to}` : `all-time-${todayIso()}`;
      downloadBlob(blob, `nationwide-export-${span}.xlsx`);
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't create the export.") });
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div className="space-y-5 pb-24">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Data export</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Every record as one Excel workbook, a sheet for each dataset with all its columns. Passwords and stored
          PDF files are never included. Each download is recorded in the audit log.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Period</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="w-fit">
            <SegmentedControl<Period>
              ariaLabel="Period"
              options={[
                { value: "all", label: "All time" },
                { value: "range", label: "Date range" },
              ]}
              value={period}
              onChange={setPeriod}
            />
          </div>
          {period === "range" && (
            <DateRangeControl
              from={from}
              to={to}
              presets={PRESETS}
              onChange={(f, t) => {
                setFrom(f);
                setTo(t);
              }}
            />
          )}
          <p className="text-xs text-muted-foreground">
            {period === "range"
              ? "Records are picked by the date they were created. Lists such as customers and staff are always exported whole."
              : "Everything on record, from the first day."}
          </p>
        </CardContent>
      </Card>

      {error && !datasets && <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />}

      {!datasets && !error && (
        <Card>
          <CardContent className="space-y-3 pt-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </CardContent>
        </Card>
      )}

      {datasets &&
        GROUPS.map((group) => {
          const items = datasets.filter((d) => d.group === group);
          if (!items.length) return null;
          const allOn = items.every((d) => selected?.has(d.key));
          return (
            <Card key={group}>
              <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle>{group}</CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => toggle(items.map((d) => d.key), !allOn)}
                >
                  {allOn ? "Clear" : "Select all"}
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {items.map((d) => {
                    const id = `dataset-${d.key}`;
                    return (
                      <li key={d.key}>
                        <label
                          htmlFor={id}
                          className="flex min-h-11 cursor-pointer items-start gap-3 px-6 py-3 hover:bg-muted/50"
                        >
                          <input
                            id={id}
                            type="checkbox"
                            checked={selected?.has(d.key) ?? false}
                            onChange={(e) => toggle([d.key], e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-foreground"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-foreground">{d.label}</span>
                            <span className="block text-xs text-pretty text-muted-foreground">{d.description}</span>
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums text-foreground">
                            {isCounting ? (
                              <Skeleton className="ml-auto h-4 w-10" />
                            ) : (
                              d.count.toLocaleString("en-IN")
                            )}
                            {!d.dated && period === "range" && (
                              <span className="block text-[11px] text-muted-foreground">whole list</span>
                            )}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          );
        })}

      {datasets && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/95 px-4 py-3 shadow-sm backdrop-blur">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {chosen.length === 0
              ? "Choose at least one dataset."
              : `${chosen.length} ${chosen.length === 1 ? "sheet" : "sheets"} · ${
                  isCounting ? "counting rows" : `${rowTotal.toLocaleString("en-IN")} rows`
                }`}
          </p>
          <Button type="button" onClick={download} isLoading={isDownloading} disabled={!chosen.length}>
            <Download className="h-4 w-4" aria-hidden />
            Download Excel
          </Button>
        </div>
      )}
    </div>
  );
}
