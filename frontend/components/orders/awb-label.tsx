import type { AwbLabelDto, AwbLabelParty } from "@nationwide/shared-types";
import { Logo } from "@/components/brand/logo";
import { CONTACT_PHONE } from "@/lib/constants/contact";
import { SITE_URL } from "@/lib/constants/site";
import { code128Bars } from "@/components/orders/code128";
import { cn } from "@/lib/utils/cn";

/**
 * Our own AWB label: 100 x 150 mm (4 x 6 in), the size thermal label printers take, and black
 * ink only, because those printers have no other colour and brand red would print as grey.
 * It carries the provider's AWB number as a scannable Code 128 barcode, who it goes to, who it
 * comes from, and the carrier. The reseller it was booked through (ICL, World First...) is left
 * off on purpose: the customer deals with NationWide, and the label is in their hands.
 */
export function AwbLabel({ label, piece, of }: { label: AwbLabelDto; piece?: number; of?: number }) {
  const site = new URL(SITE_URL).host.replace(/^www\./, "");
  const bookedOn = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(label.bookedAt));

  return (
    <article
      aria-label={`AWB label ${label.awbNo}`}
      className="awb-label flex h-[150mm] w-[100mm] flex-col overflow-hidden border border-black bg-white text-black"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b-2 border-black px-3 py-2">
        {/* compact: the mark and name without the tagline, which a label has no room for. */}
        <Logo variant="compact" tone="mono" size="sm" />
        <div className="whitespace-nowrap text-right text-[8pt] leading-tight">
          <p className="font-semibold">NationWide Logistics</p>
          <p>{CONTACT_PHONE}</p>
          <p>{site}</p>
        </div>
      </header>

      <div className="grid shrink-0 grid-cols-[1fr_auto] border-b border-black">
        <div className="min-w-0 px-3 py-1.5">
          <p className="text-[7pt] font-semibold uppercase tracking-wider">Carrier</p>
          <p className="truncate text-[11pt] font-bold leading-tight">{label.vendorName || "International courier"}</p>
          {label.serviceName && <p className="truncate text-[9pt] font-medium leading-tight">{label.serviceName}</p>}
        </div>
        <div className="flex min-w-[22mm] flex-col items-center justify-center gap-1 border-l border-black px-3 py-1.5 text-center">
          <p className="text-[7pt] font-semibold uppercase leading-none tracking-wider">
            {label.doxSpx === "DOX" ? "Documents" : "Parcel"}
          </p>
          <p className="font-mono text-[14pt] font-bold leading-none">{label.doxSpx || "SPX"}</p>
        </div>
      </div>

      <div className="shrink-0 border-b border-black px-3 pb-1.5 pt-2">
        <Barcode value={label.awbNo} height={52} />
        <p className="mt-1 text-center font-mono text-[15pt] font-bold tracking-[0.12em]">{label.awbNo}</p>
      </div>

      {/* Ship to takes the room that is left. Only its street lines can give way to a very long
          address: the country and phone, and everything below, always print. */}
      <section aria-label="Ship to" className="flex min-h-0 flex-1 flex-col border-b border-black px-3 py-1.5">
        <p className="text-[7pt] font-semibold uppercase tracking-wider">Ship to</p>
        <Consignee party={label.consignee} />
      </section>

      <section aria-label="From" className="shrink-0 border-b border-black px-3 py-1">
        <p className="text-[7pt] font-semibold uppercase tracking-wider">From</p>
        <Shipper party={label.shipper} />
      </section>

      <dl className="grid shrink-0 grid-cols-4 border-b border-black text-center">
        <Cell term="Route" value={`${label.origin || "IN"} → ${label.destination}`} />
        <Cell term="Pieces" value={piece && of ? `${piece} of ${of}` : String(label.pieces)} />
        <Cell term="Weight" value={label.weightKg ? `${Number(label.weightKg)} kg` : "Not given"} />
        <Cell term="Booked" value={bookedOn} last />
      </dl>

      <footer className="shrink-0 space-y-0.5 px-3 py-1.5 text-[7.5pt] leading-tight">
        <div className="flex justify-between gap-3 whitespace-nowrap">
          <p>
            Ref <span className="font-mono font-semibold">{label.customerRefNo}</span>
          </p>
          {label.forwardingNo && (
            <p className="min-w-0 truncate">
              Carrier no. <span className="font-mono font-semibold">{label.forwardingNo}</span>
            </p>
          )}
        </div>
        <div className="flex justify-between gap-3">
          <p className="min-w-0 truncate">{label.content ? `Contents: ${label.content}` : ""}</p>
          <p className="shrink-0">Track at {site}/track</p>
        </div>
      </footer>
    </article>
  );
}

/** The consignee, large: the block a sorter reads first. Country in capitals, as carriers print it. */
function Consignee({ party }: { party: AwbLabelParty }) {
  const cityLine = [party.city, party.state, party.pincode].filter(Boolean).join(", ");
  const country = countryName(party.country);
  // A long address steps down a size rather than lose lines.
  const long = [party.name, party.contact, party.address1, party.address2, cityLine].join("").length > 150;
  return (
    <address
      className={cn(
        "flex min-h-0 flex-1 flex-col not-italic [overflow-wrap:anywhere]",
        long ? "text-[8.5pt] leading-[1.25]" : "text-[9.5pt] leading-[1.3]",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <p className={cn("line-clamp-2 font-bold leading-tight", long ? "text-[10pt]" : "text-[11pt]")}>{party.name}</p>
        {party.contact && <p className="line-clamp-1">Attn: {party.contact}</p>}
        {party.address1 && <p className="line-clamp-2">{party.address1}</p>}
        {party.address2 && <p className="line-clamp-2">{party.address2}</p>}
        {cityLine && <p className="line-clamp-1">{cityLine}</p>}
      </div>
      <div className="shrink-0">
        {country && <p className={cn("font-bold uppercase", long ? "text-[9.5pt]" : "text-[10.5pt]")}>{country}</p>}
        {party.phone && <p className="font-semibold">Tel: {party.phone}</p>}
      </div>
    </address>
  );
}

/** The shipper in three short lines, as carrier labels keep the sender out of the way. */
function Shipper({ party }: { party: AwbLabelParty }) {
  const street = [party.address1, party.address2].filter(Boolean).join(", ");
  const place = [party.city, party.state, party.pincode, countryName(party.country).toUpperCase()]
    .filter(Boolean)
    .join(", ");
  return (
    <address className="text-[7.5pt] not-italic leading-tight">
      <p className="truncate">
        <span className="font-semibold">{party.name}</span>
        {party.phone && <span> · Tel: {party.phone}</span>}
      </p>
      {street && <p className="truncate">{street}</p>}
      {place && <p className="truncate">{place}</p>}
    </address>
  );
}

function Cell({ term, value, last = false }: { term: string; value: string; last?: boolean }) {
  return (
    <div className={last ? "px-1 py-1" : "border-r border-black px-1 py-1"}>
      <dt className="text-[6.5pt] font-semibold uppercase tracking-wider">{term}</dt>
      <dd className="truncate text-[8.5pt] font-bold">{value}</dd>
    </div>
  );
}

/** One printer dot at 203 dpi, the usual thermal label printer: 8 dots per mm. */
const DOT_MM = 0.125;
/** Room for the barcode inside the label's side padding. */
const BARCODE_MAX_MM = 90;

/**
 * How wide one barcode module prints, in mm: as wide as fits, but always a whole number of
 * printer dots, so every bar of the same width prints the same width (a scanner reads the
 * ratios). Never under 2 dots, the narrowest bar a 203 dpi head prints reliably, nor over 1 mm.
 */
export function barcodeModuleMm(totalModules: number): number {
  const dots = Math.floor(BARCODE_MAX_MM / totalModules / DOT_MM);
  return Math.min(8, Math.max(2, dots)) * DOT_MM;
}

/**
 * A Code 128 barcode as SVG. crispEdges keeps each bar a solid block on a thermal printer
 * instead of anti-aliased grey.
 */
export function Barcode({ value, height }: { value: string; height: number }) {
  let drawn: ReturnType<typeof code128Bars>;
  try {
    drawn = code128Bars(value);
  } catch {
    return <p className="text-center text-[8pt]">This AWB number cannot be drawn as a barcode.</p>;
  }
  // Ten modules of white each side: scanners need the quiet zone to find the start.
  const quiet = 10;
  const width = drawn.modules + quiet * 2;
  const moduleMm = barcodeModuleMm(width);
  return (
    <svg
      role="img"
      aria-label={`Barcode for ${value}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="mx-auto block h-[16mm] max-w-full"
      style={{ width: `${width * moduleMm}mm` }}
    >
      <rect width={width} height={height} fill="#fff" />
      {drawn.bars.map(([x, w]) => (
        <rect key={x} x={x + quiet} y={0} width={w} height={height} fill="#000" />
      ))}
    </svg>
  );
}

export function countryName(code: string): string {
  if (!code) return "";
  if (!/^[A-Za-z]{2}$/.test(code)) return code;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
