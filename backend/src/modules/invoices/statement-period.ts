/**
 * The window an invoice statement covers, read from two calendar dates (YYYY-MM-DD, both
 * inclusive, in India time). Pure, so it is tested on its own.
 */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The first instant of `from` and the first instant after `to`, both at midnight IST. */
export function statementBounds(
  from: string,
  to: string,
): { start: Date; end: Date } {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) {
    throw new Error('Dates must be YYYY-MM-DD');
  }
  const start = new Date(`${from}T00:00:00+05:30`);
  const end = new Date(`${to}T00:00:00+05:30`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

/**
 * What kind of statement the window is, as it heads the document: "Monthly statement, November
 * 2026", "Quarterly statement, Q3 FY 2026-27 (Oct to Dec 2026)", "Yearly statement, FY 2026-27",
 * or the dates themselves for anything else. Quarters and years follow the Indian financial year
 * (April to March), which is the year the customer files GST against.
 */
export function statementPeriodLabel(
  from: string,
  to: string,
): { kind: 'Monthly' | 'Quarterly' | 'Yearly' | 'Custom'; label: string } {
  const a = parts(from);
  const b = parts(to);
  const startsMonth = a.d === 1;
  const endsMonth = b.d === lastDayOfMonth(b.y, b.m);
  const months = (b.y - a.y) * 12 + (b.m - a.m) + 1;

  if (startsMonth && endsMonth) {
    if (months === 1) {
      return { kind: 'Monthly', label: `${MONTHS[a.m - 1]} ${a.y}` };
    }
    const fyStart = a.m >= 4 ? a.y : a.y - 1;
    const fy = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
    if (months === 12 && a.m === 4) {
      return { kind: 'Yearly', label: `FY ${fy}` };
    }
    // Apr-Jun is Q1, Jul-Sep Q2, Oct-Dec Q3, Jan-Mar Q4.
    if (months === 3 && [1, 4, 7, 10].includes(a.m)) {
      const q = a.m === 1 ? 4 : (a.m - 4) / 3 + 1;
      const range =
        a.y === b.y
          ? `${SHORT[a.m - 1]} to ${SHORT[b.m - 1]} ${b.y}`
          : `${SHORT[a.m - 1]} ${a.y} to ${SHORT[b.m - 1]} ${b.y}`;
      return { kind: 'Quarterly', label: `Q${q} FY ${fy} (${range})` };
    }
  }

  const fmt = (p: { y: number; m: number; d: number }) =>
    `${p.d} ${SHORT[p.m - 1]} ${p.y}`;
  return { kind: 'Custom', label: `${fmt(a)} to ${fmt(b)}` };
}
