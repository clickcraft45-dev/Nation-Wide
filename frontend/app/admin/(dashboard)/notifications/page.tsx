"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BellOff, BellRing, MessageCircle, Smartphone } from "lucide-react";
import type {
  NotificationSettingDto,
  UpdateNotificationSettingDto,
} from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils/format-date-time";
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
import { StatCard } from "@/components/ui/stat-card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";

type Channel = "whatsappEnabled" | "pushEnabled";

const CHANNEL_NAME: Record<Channel, string> = {
  whatsappEnabled: "WhatsApp",
  pushEnabled: "phone notification",
};

/**
 * On/off switches for every automatic message a customer receives, per channel. A switch takes
 * effect on the next message: the server reads it on every send.
 */
export default function AdminNotificationsPage() {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<NotificationSettingDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** "template:channel" of each switch whose change is still being saved. */
  const [saving, setSaving] = useState<Set<string>>(new Set());

  function load() {
    setIsLoading(true);
    setError(null);
    apiClient
      .get<NotificationSettingDto[]>("/admin/notification-settings")
      .then(setSettings)
      .catch((err) => setError(errorMessage(err, "Failed to load notification settings.")))
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // Fetching on mount is a one-shot lookup, not a subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function toggle(setting: NotificationSettingDto, channel: Channel, next: boolean) {
    const key = `${setting.template}:${channel}`;
    // Flip it at once so the switch answers the tap; put it back if the server refuses.
    setSettings((all) =>
      all.map((s) => (s.template === setting.template ? { ...s, [channel]: next } : s)),
    );
    setSaving((all) => new Set(all).add(key));
    try {
      const body: UpdateNotificationSettingDto = { [channel]: next };
      const updated = await apiClient.patch<NotificationSettingDto>(
        `/admin/notification-settings/${encodeURIComponent(setting.template)}`,
        body,
      );
      setSettings((all) => all.map((s) => (s.template === updated.template ? updated : s)));
      showToast({
        variant: "success",
        title: `${setting.label}: ${CHANNEL_NAME[channel]} ${next ? "on" : "off"}`,
      });
    } catch (err) {
      setSettings((all) =>
        all.map((s) => (s.template === setting.template ? { ...s, [channel]: !next } : s)),
      );
      showToast({ variant: "error", title: errorMessage(err, "Couldn't save that switch.") });
    } finally {
      setSaving((all) => {
        const rest = new Set(all);
        rest.delete(key);
        return rest;
      });
    }
  }

  const groups = useMemo(() => {
    const map = new Map<string, NotificationSettingDto[]>();
    for (const s of settings) map.set(s.group, [...(map.get(s.group) ?? []), s]);
    return [...map.entries()];
  }, [settings]);

  const counts = useMemo(
    () => ({
      whatsappOff: settings.filter((s) => !s.whatsappEnabled).length,
      pushOff: settings.filter((s) => !s.pushEnabled).length,
      sent: settings.reduce((sum, s) => sum + s.last30Days.total, 0),
      failed: settings.reduce((sum, s) => sum + s.last30Days.failed, 0),
    }),
    [settings],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Notifications</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Choose which automatic messages customers receive, on WhatsApp and as a phone
          notification. A change applies to the next message. Invoices, receipts and anything you
          send from{" "}
          <Link href="/admin/whatsapp" className="font-medium text-foreground underline">
            Send WhatsApp
          </Link>{" "}
          always go out.
        </p>
      </div>

      {!isLoading && !error && settings.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="WhatsApp messages off"
            value={`${counts.whatsappOff} of ${settings.length}`}
            icon={MessageCircle}
          />
          <StatCard
            label="Phone notifications off"
            value={`${counts.pushOff} of ${settings.length}`}
            icon={Smartphone}
          />
          <StatCard
            label="WhatsApp sent, last 30 days"
            value={counts.sent.toLocaleString("en-IN")}
            icon={BellRing}
          />
          <StatCard
            label="Failed, last 30 days"
            value={counts.failed.toLocaleString("en-IN")}
            icon={BellOff}
            caption={counts.sent > 0 ? `${Math.round((counts.failed / counts.sent) * 100)}% of sent` : undefined}
          />
        </div>
      )}

      {isLoading && <TableSkeleton columns={4} rows={8} />}
      {!isLoading && error && <ErrorState message={error} onRetry={load} />}
      {!isLoading && !error && settings.length === 0 && (
        <EmptyState
          icon={<BellRing className="h-8 w-8" aria-hidden />}
          title="No automatic messages to control"
        />
      )}

      {!isLoading && !error && settings.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Message</TableHead>
              <TableHead className="whitespace-nowrap">Last 30 days</TableHead>
              <TableHead className="text-center">WhatsApp</TableHead>
              <TableHead className="text-center whitespace-nowrap">Phone push</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map(([group, rows]) => (
              <Fragment key={group}>
                <tr className="bg-white/40">
                  <th
                    scope="colgroup"
                    colSpan={4}
                    className="px-4 py-2 text-left text-xs font-semibold text-foreground"
                  >
                    {group}
                  </th>
                </tr>
                {rows.map((s) => {
                  const bothOff = !s.whatsappEnabled && !s.pushEnabled;
                  return (
                    <TableRow key={s.template} className={bothOff ? "bg-muted/40" : undefined}>
                      <TableCell className="max-w-xl align-top">
                        <p className="font-medium text-foreground">
                          {s.label}
                          {bothOff && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              Not sent
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">{s.trigger}</p>
                        <details className="group mt-1">
                          <summary className="inline-flex min-h-8 cursor-pointer items-center rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className="group-open:hidden">Show message</span>
                            <span className="hidden group-open:inline">Hide message</span>
                          </summary>
                          <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-white/60 p-3 text-xs leading-relaxed text-foreground">
                            {s.preview}
                          </p>
                        </details>
                        {s.updatedAt && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Changed {formatDateTime(s.updatedAt)}
                            {s.updatedByName ? ` by ${s.updatedByName}` : ""}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap align-top tabular-nums">
                        {s.last30Days.total.toLocaleString("en-IN")} sent
                        {s.last30Days.failed > 0 && (
                          <p className="text-xs text-danger">
                            {s.last30Days.failed.toLocaleString("en-IN")} failed
                          </p>
                        )}
                      </TableCell>
                      {(["whatsappEnabled", "pushEnabled"] as const).map((channel) => (
                        <TableCell key={channel} className="text-center align-top">
                          <Switch
                            checked={s[channel]}
                            isLoading={saving.has(`${s.template}:${channel}`)}
                            onChange={(next) => toggle(s, channel, next)}
                            label={`${s.label} by ${CHANNEL_NAME[channel]}`}
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
