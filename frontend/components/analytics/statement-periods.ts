/**
 * The windows an invoice statement can cover, offered as choices: calendar months, and quarters
 * and years of the Indian financial year (April to March), which is what a customer files GST
 * against. Each option's value is "from|to", both YYYY-MM-DD and inclusive.
 */

export type StatementPeriodKind = "month" | "quarter" | "year" | "custom";

export interface PeriodOption {
  value: string;
  label: string;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** m is 1-12. */
const firstOf = (y: number, m: number) => `${y}-${pad(m)}-01`;
const lastOf = (y: number, m: number) => `${y}-${pad(m)}-${pad(lastDay(y, m))}`;

function parse(today: string): { y: number; m: number } {
  const [y, m] = today.split("-").map(Number);
  return { y, m };
}

/** Financial year starting in April of `startYear`, as "2026-27". */
const fyLabel = (startYear: number) => `${startYear}-${pad((startYear + 1) % 100)}`;
const fyStartOf = (y: number, m: number) => (m >= 4 ? y : y - 1);

/** This month and the `count - 1` before it, newest first. */
export function monthOptions(today: string, count = 24): PeriodOption[] {
  let { y, m } = parse(today);
  const out: PeriodOption[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      value: `${firstOf(y, m)}|${lastOf(y, m)}`,
      label: `${MONTHS[m - 1]} ${y}`,
    });
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

/** This financial quarter and the ones before it, newest first. Q1 is April to June. */
export function quarterOptions(today: string, count = 8): PeriodOption[] {
  const { y, m } = parse(today);
  // The first month of the quarter today falls in: Jan, Apr, Jul or Oct.
  let qy = y;
  let qm = Math.floor((m - 1) / 3) * 3 + 1;
  const out: PeriodOption[] = [];
  for (let i = 0; i < count; i += 1) {
    const endM = qm + 2;
    const fy = fyStartOf(qy, qm);
    const q = qm === 1 ? 4 : (qm - 4) / 3 + 1;
    out.push({
      value: `${firstOf(qy, qm)}|${lastOf(qy, endM)}`,
      label: `Q${q} FY ${fyLabel(fy)} (${SHORT[qm - 1]} to ${SHORT[endM - 1]} ${qy})`,
    });
    qm -= 3;
    if (qm < 1) {
      qm += 12;
      qy -= 1;
    }
  }
  return out;
}

/** This financial year and the ones before it, newest first. */
export function yearOptions(today: string, count = 5): PeriodOption[] {
  const { y, m } = parse(today);
  const start = fyStartOf(y, m);
  return Array.from({ length: count }, (_, i) => {
    const fy = start - i;
    return { value: `${fy}-04-01|${fy + 1}-03-31`, label: `FY ${fyLabel(fy)}` };
  });
}

export function splitPeriod(value: string): { from: string; to: string } {
  const [from = "", to = ""] = value.split("|");
  return { from, to };
}
