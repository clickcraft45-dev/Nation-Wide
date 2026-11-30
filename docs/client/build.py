def ul(items): return "<ul>" + "".join("<li>%s</li>" % i for i in items) + "</ul>"
def card(t, b): return "<div class='card'><h4>%s</h4><p>%s</p></div>" % (t, b)
def grid(cards, cols=2): return "<div class='grid g%d'>" % cols + "".join(card(*c) for c in cards) + "</div>"

features = {
"Public website and brand": [
 "Custom branded marketing site: home, about, services, how it works, prices, offers, events, FAQs, contact, business page, shipping guidelines, privacy, terms",
 "Home page with a globe showing India-first freight lanes, rolling headline text managed from the admin",
 "Country pages (/courier-to/...) for every destination, each with its own search-friendly content",
 "Real Google reviews on the home page, plus a feedback flow after delivery that is moderated before it is published",
 "Installable app experience (PWA), offline page, app icons, branded loading states",
],
"SEO": [
 "Location-led metadata and structured data (schema) for local search",
 "Auto-generated sitemap, robots file and social share images",
 "Search Console verification in place",
 "One page per destination country for long-tail searches such as courier to a given country",
 "Fast edge hosting on Cloudflare with a pre-deploy health check that blocks a broken release",
],
"Tracking": [
 "Public tracking page: enter an AWB or order number, no login needed",
 "Live status pulled from the carriers (World First, Atlantic, United Express, ICL) and shown in one timeline",
 "Shows sender, consignee and the forwarding number when a parcel changes hands",
 "Tracks carrier AWBs even before an order carries them",
 "Rate limited to protect against scraping",
],
"Instant pricing and quotes": [
 "Quote in minutes: country, weight and box dimensions give volumetric vs actual weight",
 "Carrier comparison across DHL, DHL Express, FedEx and UPS in INR",
 "Fuel surcharge, PSS and GST handled in the price, with remote-area lists loaded",
 "Typo-tolerant country search used by every destination picker, real flag images",
 "Quote lifecycle: open, accepted, declined, expired, with progress shown on the quote card",
 "Coupons customers can apply, with admin-set rules",
 "Worldwide postal code lookup",
],
"Rate sheet management (admin)": [
 "A rate sheet per provider, with all-in rates, weight slabs and per-kg bands",
 "Excel in and out per provider card, with a preview and a diff before anything is applied",
 "Country-to-zone maps imported for FedEx, UPS and DHL tariffs",
 "Margin per kg applied to the whole weight, so the price is exactly what the admin set",
 "Fuel and PSS read from the carrier's page and checked, with carrier links beside each entry",
 "Prohibited goods per provider, shown to the customer before booking",
 "Add a country or region by provider and zone in a single step",
],
"Booking and pickup": [
 "Customer books a door pickup with a Google Maps address search and a dropped pin",
 "Multiple delivery addresses in one booking, items that carry their type, item catalog",
 "Box 1, box 2 separation, unit switching between boxes and pieces",
 "Saved pickup locations, alternate phone number everywhere a phone is taken",
 "Warehouse drop-off option handled by the admin",
 "Pickup requests broadcast to partners, first to accept takes the job",
 "Pickup KYC captured at the door",
 "Admin can book a pickup with no parcel details; the partner records them on arrival",
],
"Pickup partner app (phone, one-handed)": [
 "Large touch targets, daylight-readable, built for use outdoors",
 "Live request feed, map view, history, my pickups",
 "Phone push notifications for new pickups, quieter by design",
 "Google Calendar entries for scheduled pickups",
 "Marks what was picked, weights, price changes and part payments at the door",
 "Collects cash or UPI and records a split payment",
],
"Customer portal": [
 "Dashboard, orders, quotes, pickup requests, bills and documents in one place",
 "Pickup progress bar and partner contact details",
 "Profile completion prompt; Google sign-in, with a mobile number asked on first sign-up",
 "Download invoices and receipts, cancel with a clear refund receipt",
 "Online payment by UPI (YouPI gateway) with signed webhook confirmation",
],
"B2B portal": [
 "By invitation: admin generates a private link, even for a business not yet on file, and can email it",
 "Business orders, invoices, tracking and account in one portal, with sign-out",
 "Invoice schedules and approved dues for repeat customers",
 "Admin has one People page for every kind of account, with a link manager",
],
"Admin console (dense tables)": [
 "Command centre and dashboard with server-side analytics for a chosen date range, plus reports",
 "Orders, shipments, quotes, pickup requests, assignments, warehouse drop-offs",
 "AWB booking with live carrier APIs, AWB label sheet, provider dropdown lists",
 "Payments: split payments on mark-paid, online payment confirm and reject, payment filters",
 "Admin cancel in transit with a set refund and cancellation receipt",
 "Customers, pickup partners, internal users, roles including SUPER_ADMIN",
 "Coupons, announcements, events and offers, item catalog, pincode setup, expenses with admin-owned categories",
 "Audit logs for every sensitive action",
 "Data export: every business table as one Excel workbook",
 "Mail and WhatsApp console, integrations, settings",
],
"Invoicing and documents": [
 "GST tax invoice builder: numbered invoice with consignor, consignee and boxes",
 "Customs invoice builder for export paperwork",
 "Invoice review before sending; invoice PDF sent by email and by WhatsApp when an order is created paid or marked paid",
 "Cancellation receipts, brand templates, door surcharge and fuel lines",
 "Expense bills tracked against orders",
],
"Messaging": [
 "Transactional email (new look), password reset, manual send",
 "WhatsApp notifications and invoice delivery through a verified, signed webhook",
 "Push notifications to partners and customers",
],
"Security and reliability": [
 "Role-based access on every route; admin URLs answer 404 to the unauthorised",
 "Source-level security review: all 20 findings fixed, plus a penetration test pass",
 "CSP and security headers, rate limiting, hashed refresh tokens, 10-character minimum passwords",
 "PostgreSQL with Prisma migrations, Redis queues, S3 storage for PDFs and logos",
 "Account erasure on request; privacy policy written for Google verification",
 "Automated tests across backend and frontend, CI on every change, deploy checks",
],
}

css = """
@page{size:A4;margin:0}
*{box-sizing:border-box}
body{font-family:'Poppins','Segoe UI',Arial,sans-serif;color:#0b0b0c;margin:0;font-size:10.5pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:18mm 17mm 16mm;page-break-after:always;position:relative;overflow:hidden}
.page:last-child{page-break-after:auto}
.cover{background:#0b0b0c;color:#fff;display:flex;flex-direction:column;justify-content:space-between}
.cover .brand{letter-spacing:.3em;font-size:10pt;color:#d4d4d8}
.cover .bar{width:56px;height:6px;background:#7f1020;margin-bottom:18px}
.cover h1{font-size:36pt;line-height:1.12;margin:0 0 14px;font-weight:600}
.cover p{color:#d4d4d8;font-size:13pt;max-width:140mm;margin:0}
.cover .foot{color:#a1a1aa;font-size:9.5pt}
h2{font-size:21pt;margin:0 0 4px;font-weight:600}
.lede{color:#52525b;margin:0 0 12px}
.kick{font-size:8.5pt;letter-spacing:.18em;text-transform:uppercase;color:#7f1020;font-weight:600;margin-bottom:6px}
h3{font-size:12pt;margin:14px 0 6px;border-left:4px solid #7f1020;padding-left:9px}
h4{margin:0 0 3px;font-size:10.5pt}
p{margin:0 0 8px}
.grid{display:grid;gap:9px;margin:8px 0 4px}.g2{grid-template-columns:1fr 1fr}
.card{border:1px solid #e4e4e7;border-radius:8px;padding:9px 12px;background:#fafafa;break-inside:avoid}
.card p{margin:0;font-size:9.3pt;color:#3f3f46}
table{width:100%;border-collapse:collapse;font-size:9.5pt;margin:8px 0}
th{background:#0b0b0c;color:#fff;text-align:left;padding:7px 9px;font-weight:500}
td{padding:7px 9px;border-bottom:1px solid #e4e4e7;vertical-align:top}
tr{break-inside:avoid}
.ok{color:#15803d;font-weight:600}
ul{margin:4px 0 8px;padding-left:18px}li{margin:2px 0;font-size:9.3pt;line-height:1.4}
.big{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:10px 0 10px}
.big div{border-top:3px solid #7f1020;padding-top:6px}.big b{font-size:19pt;display:block}.big span{font-size:8.5pt;color:#52525b}
.note{font-size:8.5pt;color:#71717a;margin-top:10px}
.two{columns:2;column-gap:9mm}
.two section{break-inside:avoid;margin-bottom:4px}
.two h3{margin-top:0}
.callout{background:#0b0b0c;color:#fff;border-radius:10px;padding:12px 16px;margin:12px 0}
.callout p{color:#f4f4f5;margin:0}
"""

body = []
body.append("""<div class="page cover">
<div class="brand">NATIONWIDE LOGISTICS</div>
<div><div class="bar"></div><h1>One platform for cross-border shipping, from quote to doorstep</h1>
<p>What was agreed, what was delivered, where the market falls short, and the complete feature list.</p></div>
<div class="foot">Project delivery review &middot; November 2026</div></div>""")

body.append("""<div class="page"><div class="kick">1 &middot; Where we started</div>
<h2>What we agreed, and what you have</h2>
<p class="lede">The original brief had three items. Each is delivered, and each went well past what was discussed.</p>
<table><tr><th style="width:27%">Discussed</th><th>Delivered</th><th style="width:15%">Status</th></tr>
<tr><td><b>Custom branded website with tracking</b></td><td>A five-surface platform: public site, customer portal, B2B portal, admin console and a pickup partner phone app. Tracking is live against four carrier systems in one timeline, with sender and consignee shown.</td><td class="ok">Delivered, expanded</td></tr>
<tr><td><b>Rate sheet management</b></td><td>Per-provider rate sheets with Excel import and export, preview and diff before applying, zone maps for DHL, FedEx and UPS, margins, fuel and PSS tracking, prohibited goods.</td><td class="ok">Delivered, expanded</td></tr>
<tr><td><b>SEO</b></td><td>Structured data, location-led metadata, sitemap, robots, Search Console, a page for every destination country, fast edge hosting.</td><td class="ok">Delivered</td></tr></table>
<h3>Added beyond the brief</h3>
<div class="big"><div><b>5</b><span>connected apps, one login system</span></div><div><b>240+</b><span>destination countries priced</span></div><div><b>4</b><span>carrier brands resold: DHL, DHL Express, FedEx, UPS</span></div><div><b>45</b><span>database models behind it</span></div></div>""" + grid([
("Instant quotes and booking","A customer prices a parcel in minutes and books a door pickup without calling anyone."),
("Pickup partner app","Requests are broadcast to partners, accepted on a phone, and completed with payment at the door."),
("Live AWB booking","Admin books shipments directly with carrier APIs and prints the label."),
("Invoicing","GST tax invoices, customs invoices and cancellation receipts, sent by email and WhatsApp."),
("Online payments","UPI checkout with a signed webhook, plus split cash and online payments at the door."),
("B2B portal","Invite-only business accounts with orders, invoices and dues."),
("Command centre and reports","Analytics for any date range, audit logs, and a full Excel export of every table."),
("Security work","A full source audit and penetration test pass, with every finding fixed."),
], 2) + "</div>")

body.append("""<div class="page"><div class="kick">2 &middot; The market</div>
<h2>How people ship abroad from India today</h2>
<p class="lede">An assessment of the common options, not a market-size report. It describes how each model behaves for a sender.</p>
<table><tr><th style="width:22%">Option</th><th>What it does well</th><th>Where it falls short</th></tr>
<tr><td><b>Carrier counters</b><br>(direct DHL, FedEx, UPS)</td><td>Brand trust, reliable network</td><td>One carrier only, no price comparison, retail rates, pickup often needs a call</td></tr>
<tr><td><b>Local courier agents</b></td><td>Personal service, flexible, cash friendly</td><td>Quote by phone or WhatsApp, no standard price, no tracking page, paper invoices, depends on one person</td></tr>
<tr><td><b>Shipping aggregators</b></td><td>Online booking, several carriers</td><td>Built for domestic e-commerce first; international is an add-on, weaker on door pickup, customs paperwork and personal support</td></tr>
<tr><td><b>Freight forwarders</b></td><td>Strong for bulk and B2B</td><td>Slow to quote, little self-service, not made for a single parcel</td></tr></table>
<h3>The gap</h3>""" + ul([
"<b>No instant, comparable price</b> for a one-off international parcel in INR, across several carriers.",
"<b>Pickup is a phone call</b>: no booking, no status, no partner visibility.",
"<b>Tracking is fragmented</b>: the sender has to open a different site for each carrier.",
"<b>Paperwork is manual</b>: GST invoices, customs invoices and receipts are made by hand.",
"<b>Trust is hard to see online</b> for a sender handing over something valuable to a stranger.",
"<b>Business customers</b> have no portal for repeat shipping, invoices and dues.",
]) + """<div class="callout"><p><b>The opportunity:</b> be the one company a sender deals with, with one price, one pickup, one tracking page and one invoice, whichever carrier moves the parcel.</p></div>
<p class="note">Competitor comparisons are qualitative and describe how each model typically works. Named competitors and market figures can be added if the client wants them.</p></div>""")

body.append("""<div class="page"><div class="kick">3 &middot; Our position</div>
<h2>Where NationWide is clearly ahead</h2>
<p class="lede">Each row is a gap from the previous page, with what is built to close it.</p>
<table><tr><th style="width:26%">Market gap</th><th>What we built</th></tr>
<tr><td>No instant price</td><td>Quote engine over DHL, DHL Express, FedEx and UPS rate sheets with volumetric weight, fuel, PSS and GST, in INR, with coupons</td></tr>
<tr><td>Pickup is a phone call</td><td>Online booking with a map pin, broadcast to partners, one-handed partner app with push, progress bar for the customer</td></tr>
<tr><td>Fragmented tracking</td><td>One public tracking page fed by four carrier systems, with sender, consignee and forwarding number</td></tr>
<tr><td>Manual paperwork</td><td>GST and customs invoice builders, cancellation receipts, PDFs by email and WhatsApp</td></tr>
<tr><td>Trust</td><td>Real Google reviews, moderated feedback, clear refund receipts, security audited</td></tr>
<tr><td>Business customers</td><td>Invite-only B2B portal with orders, invoices, schedules and dues</td></tr>
<tr><td>Owner has no visibility</td><td>Command centre, reports for any range, audit logs, expense tracking, Excel export of every table</td></tr></table>
<h3>What is exclusive to this build</h3>""" + grid([
("Rate sheets that run the business","Excel in, preview, diff, apply. Prices change in minutes, not days, without a developer."),
("Door-to-door in one system","Quote, pickup, payment, AWB, label, tracking, invoice and receipt all live in one place."),
("Built for the field","The partner app is designed for one hand, in daylight, on a phone."),
("Built for India","GST invoices, UPI payments, WhatsApp delivery, INR pricing, Google sign-in."),
("Typo-tolerant search","One ranked country search used everywhere, so a misspelt country still finds the right price."),
("Safe by design","Roles on every route, audit trail, rate limits, and a completed security review."),
], 2) + "</div>")

parts = list(features.items())
def block(ps):
    return "".join("<section><h3>%s</h3>%s</section>" % (t, ul(i)) for t, i in ps)
body.append("""<div class="page"><div class="kick">4 &middot; Complete list</div><h2>Every feature delivered</h2>
<p class="lede">Grouped by area. Part 1 of 3.</p><div class="two">%s</div></div>""" % block(parts[:6]))
body.append("""<div class="page"><div class="kick">4 &middot; Complete list</div><h2>Every feature delivered</h2>
<p class="lede">Part 2 of 3.</p><div class="two">%s</div></div>""" % block(parts[6:11]))
body.append("""<div class="page"><div class="kick">4 &middot; Complete list</div><h2>Every feature delivered</h2>
<p class="lede">Part 3 of 3.</p><div class="two">%s</div>
<div class="callout"><p><b>Summary:</b> the three discussed items are complete. Around them sit a booking engine, a partner app, invoicing, payments, a B2B portal, analytics and a hardened security posture.</p></div></div>""" % block(parts[11:]))

html = "<!doctype html><html><head><meta charset='utf-8'><title>NationWide Logistics: Delivery Overview</title><style>%s</style></head><body>%s</body></html>" % (css, "".join(body))
open("docs/client/NationWide-Client-Overview.html", "w", encoding="utf-8").write(html)
