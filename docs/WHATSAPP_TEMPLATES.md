# WhatsApp templates (Gupshup)

Templates are how a message reaches a customer **outside the 24-hour window** — the 24 hours after
their own last message to your number. Without one, free-form sending works only for customers who
are mid-conversation, so most invoice recipients never receive anything.

You do not need all of these. Start with `invoice_ready` and `receipt_ready`; add others as they
matter.

## 1. Create it in Gupshup

**Dashboard → WhatsApp → your app (NationWide) → Templates → Create Template**

| Field | What to put |
|---|---|
| Template Name | Exactly the name in the table below (lowercase, numbers and underscores only — Meta rejects anything else) |
| Category | **UTILITY** for every template here |
| Language | English |
| Header | None, except `invoice_ready` and `receipt_ready`, which need **Media → Document** |
| Body | Copy from the table below, `{{1}}` placeholders included |
| Sample values | Mandatory. Use the samples in the table |

**Category matters.** These are all transactional order/shipping updates, which is UTILITY.
Submitting them as MARKETING invites rejection, costs more per message, and lets customers who have
opted out of marketing stop receiving delivery updates.

Approval is Meta's, not Gupshup's — usually minutes to a few hours, occasionally longer. A rejected
template usually means the category was wrong or the sample values didn't match the body.

## 2. Wire it up

After approval, copy the template's ID from the Templates list and add an entry to
`GUPSHUP_TEMPLATES` in the backend's environment:

```
GUPSHUP_TEMPLATES='{"invoice_ready":{"id":"<id-from-gupshup>","params":["customerName","invoiceNumber","amount"]}}'
```

That is the whole change — no code, no redeploy of anything but the env var. The adapter uses a
template whenever one is configured for that notification and falls back to free-form otherwise, so
you can migrate one at a time.

> **The `params` order is not optional.** Gupshup takes a positional array (`{{1}}, {{2}}, {{3}}`)
> while the app passes named variables. The `params` array is what maps one to the other. Get it
> wrong and the message still sends — with the amount printed where the customer's name belongs.
> The order in the table below matches the `{{n}}` order in the body text; keep them together.

## 3. The templates

**All 19 below are created in Gupshup** (register updated 2 Dec 2026). `pickup_partner_assigned`
was recreated with the partner's name and number; the old variable-free one (`8c946c41-…`) is no
longer used.

Names match `NOTIFICATION_TEMPLATES` in `backend/src/modules/notifications/templates.ts`, and
the wording matches `message-bodies.ts` so customers get the same message either way. This table is
generated from that file — if you edit wording, edit it there and regenerate, don't hand-edit here.

**These read long on purpose.** Meta rejects templates with *"too many variables for its length"*:
it wants a decent amount of fixed text around each `{{n}}`. The first, terser draft of
`invoice_ready` was rejected for exactly that. (The version that was finally approved is shorter again,
but with its line breaks and a document header — that combination is what passed.) Shortening a body re-opens that rejection, so resist
trimming them.

| Template name | Body | `params` | Sample values |
|---|---|---|---|
| `invoice_ready` | Hello {{1}},<br><br>Your invoice {{2}} is ready.<br><br>Total Amount: ₹{{3}}<br><br>Thank you for choosing us. | `["customerName", "invoiceNumber", "amount"]` | Ravi Kumar / NW/2026-27/00042 / 808.00 |
| `receipt_ready` | Hi {{1}}, we have received your payment to NationWide Logistics — thank you. Receipt number: {{2}}. Amount received: ₹{{3}}. Your payment receipt PDF is attached to this message; please keep it as your proof of payment. If anything on this receipt looks wrong, reply to this message and our team will assist you. | `["customerName", "receiptNumber", "amount"]` | Ravi Kumar / RCP/2026-27/00019 / 808.00 |
| `order_confirmation` | Hello,<br><br>Your order has been confirmed successfully. 🎉<br><br>Your tracking number is: {{1}}<br><br>You can use this tracking number to track your order.<br><br>Thank you for choosing us. | `["trackingNumber"]` | NW-26-000123 |
| `tracking_number_assigned` | Your shipment with NationWide Logistics has been assigned a tracking number: {{1}}. You can use this number to follow your parcel's progress at any time. | `["trackingNumber"]` | NW-26-000123 |
| `pickup_confirmation` | Good news — your parcel has been picked up. Shipment {{1}} is now with us and on its way to its destination. We will keep you updated as it travels. | `["trackingNumber"]` | NW-26-000123 |
| `in_transit_update` | Your shipment {{1}} is currently in transit and moving towards its destination. We will let you know as soon as it is out for delivery. | `["trackingNumber"]` | NW-26-000123 |
| `out_for_delivery` | Hello,<br><br>Your order is out for delivery! 🚚<br><br>Tracking Number: {{1}}<br><br>Please be available to receive your order.<br><br>Thank you for choosing us. | `["trackingNumber"]` | NW-26-000123 |
| `delivered` | Hello,<br><br>Your order has been delivered successfully. 📦<br><br>Tracking Number: {{1}}<br><br>Thank you for choosing us. We hope you enjoy your order! | `["trackingNumber"]` | NW-26-000123 |
| `delivery_exception` | There is a delay with your shipment {{1}}. Our operations team is looking into it and we will send you an update as soon as the situation is resolved. | `["trackingNumber"]` | NW-26-000123 |
| `quote_ready` | Your shipping quote from NationWide Logistics is ready. The total amount for your shipment is ₹{{1}}. Please open the NationWide Logistics app to review the details and confirm your booking. | `["amount"]` | 808.00 |
| `quote_rejected` | We are sorry — we are unable to provide a quote for your shipment at this time. Reason: {{1}}. Please reply to this message and our team will help you find an alternative. | `["reason"]` | Destination not serviceable |
| `pickup_or_dropoff_confirmed` | Your pickup with NationWide Logistics has been confirmed. Current status: {{1}}. Our team will contact you if anything further is needed before collection. | `["status"]` | CONFIRMED |
| `pickup_request_needed` | Your quote has been accepted. To continue, please schedule a pickup for your parcel or choose to drop it at our warehouse. You can do this from the NationWide Logistics app. | `[]` | — |
| `pickup_request_received` | We have received your pickup request with NationWide Logistics. A pickup partner will be assigned shortly, and you will get a message here as soon as that happens. | `[]` | — |
| `pickup_partner_assigned` | 👤 Pickup Partner Name: {{1}}<br>📞 Contact Number: {{2}}<br><br>Your pickup partner will contact you shortly to coordinate the pickup.<br><br>Please keep your package ready.<br><br>Thank you for choosing us! | `["pickupPartnerName", "contactNumber"]` | Suresh Yadav / +919849012345 |
| `pickup_verification_complete` | Your parcel has been weighed and verified by our pickup partner. The final price for your shipment is ₹{{1}}. This is the amount payable for collection. | `["verifiedPrice"]` | 926.00 |
| `payment_collected` | We have received your payment of ₹{{1}} for your shipment with NationWide Logistics. Thank you. Your GST invoice will follow separately. | `["amount"]` | 808.00 |
| `order_created_from_pickup` | Your parcel has been accepted and your order with NationWide Logistics has been created. Your tracking number is {{1}}. We will update you as your shipment moves. | `["trackingNumber"]` | NW-26-000123 |
| `pickup_rejected` | We were unable to accept your parcel at pickup. Reason: {{1}}. Please reply to this message and our team will help you resolve this and arrange a new pickup. | `["reason"]` | Restricted item |
| `pickup_rescheduled` | Your NationWide Logistics pickup has been moved to {{1}}, between {{2}}. Reason: {{3}}. Please keep your parcel packed and ready. Reply to this message if the new time does not suit you. | `["pickupDate", "pickupTimeSlot", "reason"]` | 2026-11-28, 15:00-18:00, Vehicle in for repair |
| `pickup_cancelled` | Your NationWide Logistics pickup request has been cancelled. Reason: {{1}}. No payment was taken. Reply to this message if you would like to book a new pickup. | `["reason"]` | Customer asked to cancel |

### `invoice_ready` and `receipt_ready` need a document header

They are the only two carrying an attachment — the invoice PDF and the payment receipt PDF. Create
both with **Header → Media → Document**, and give a sample PDF when asked. A template approved with
a text header (or none) cannot carry the document — Gupshup rejects the send at runtime, the queue
retries, and the notification ends up `FAILED`.

Both are sent automatically the moment a payment is recorded, whether an admin marks it or a pickup
partner collects it at the door, so an unapproved `receipt_ready` means every paying customer's
receipt silently falls back to free-form text with no attachment.

The three templates with no variables (`params: []`) still need an entry in `GUPSHUP_TEMPLATES` to
be used; an empty array is correct, not a reason to leave them out.

## The full config, once everything is approved

Keep it on one line in the environment; it is read and parsed at send time.

```json
{
  "invoice_ready":                { "id": "a02c3938-4208-4060-9187-c84c785964a4", "params": ["customerName",  "invoiceNumber",  "amount"] },
  "order_confirmation":           { "id": "fa13aeb2-cecb-4877-a08f-b7a8f8d63c61", "params": ["trackingNumber"] },
  "tracking_number_assigned":     { "id": "f6197422-ef17-44f3-a7ef-605f2f1496fc", "params": ["trackingNumber"] },
  "pickup_confirmation":          { "id": "63c51a36-95ff-42ca-98e0-84579d8b8720", "params": ["trackingNumber"] },
  "in_transit_update":            { "id": "62f77a0d-44e1-4c0f-af81-a3ba5a80c7be", "params": ["trackingNumber"] },
  "out_for_delivery":             { "id": "8ae183b2-8917-471c-8842-47845cd356b4", "params": ["trackingNumber"] },
  "delivered":                    { "id": "5ff1c2c9-a97d-4a78-a3c5-e929fc196196", "params": ["trackingNumber"] },
  "delivery_exception":           { "id": "22cee569-c2e2-406d-8ec6-770bb7654f96", "params": ["trackingNumber"] },
  "quote_ready":                  { "id": "0f40bc4a-9db8-46d7-90a6-6f44d13bf55e", "params": ["amount"] },
  "quote_rejected":               { "id": "2630b764-f2fb-4f6e-b124-f303dfb5f69f", "params": ["reason"] },
  "pickup_or_dropoff_confirmed":  { "id": "7a2c6f2a-6a21-4083-9cf8-5689710254e1", "params": ["status"] },
  "pickup_request_needed":        { "id": "e1f043ed-830c-48d0-b66b-cff534465f22", "params": [] },
  "pickup_request_received":      { "id": "b9521ccd-563a-4b1d-8570-bb7d31dac121", "params": [] },
  "pickup_partner_assigned":      { "id": "b03b3f20-64c3-4a24-bbb7-d31710938566", "params": ["pickupPartnerName", "contactNumber"] },
  "pickup_verification_complete": { "id": "23b2e280-99c6-4810-b7f8-4a5710ef1e83", "params": ["verifiedPrice"] },
  "payment_collected":            { "id": "28dda56d-369a-4ad7-a4e8-97541928c201", "params": ["amount"] },
  "order_created_from_pickup":    { "id": "1cf2a5e1-5144-4420-8b1f-43d49a9fabf6", "params": ["trackingNumber"] },
  "pickup_rejected":              { "id": "7a510a68-a615-4838-8aba-915bf67ff6f4", "params": ["reason"] },
  "receipt_ready":                { "id": "29fddd33-d812-4bb5-a79c-4f4d92ed7ea5", "params": ["customerName",  "receiptNumber",  "amount"] }
}
```

## Sending by hand (Admin → Send WhatsApp)

Two modes, because WhatsApp has two kinds of message:

- **Template** — any template configured in `GUPSHUP_TEMPLATES`, to one customer or up to 500 at
  once. Reaches customers at any time. Fill each `{{n}}`; `customerName` can be left blank and is
  filled from each recipient's own name. `invoice_ready` and `receipt_ready` are listed but
  disabled: they carry a PDF and only go out automatically, with it.
- **Free text** — anything you type, one customer at a time. Needs no approval, but is delivered
  only if that customer messaged you in the last 24 hours; otherwise it fails in the notification
  log.

### Adding a custom template

1. Create and submit it in Gupshup as in section 1 — any name, UTILITY category.
2. Once approved, add it to `GUPSHUP_TEMPLATES` with its ID and placeholder names in `{{n}}` order:
   `"holiday_closure": { "id": "...", "params": ["date", "reopenDate"] }`
3. Restart the backend. It appears in the Send WhatsApp template list with one field per
   placeholder. There is no preview for it — its approved wording lives in Gupshup.

Never add `custom_text` to `GUPSHUP_TEMPLATES`. It is the free-text mode, and must always be sent
free-form.

Every manual send is audit-logged (who, which template, how many recipients — never the values or
the message text).

## Checking it worked

- The backend logs which adapter is live at boot. It must say the Gupshup adapter, not the stub.
- A malformed `GUPSHUP_TEMPLATES` throws rather than silently downgrading to free-form — that is
  deliberate, because a silent downgrade passes in testing (you have just messaged the number, so
  your own 24-hour window is open) and fails in production.
- Amounts are passed as plain numbers, so put the `₹` in the template body, not in the variable.

## Still missing: delivery receipts

Nothing reports back whether a message was delivered or read. `WhatsAppWebhookController` speaks
Meta's Cloud API callback format; Gupshup posts its own. Notifications stay at `SENT` regardless of
what actually happened. Sending is unaffected. See `docs/DEPLOYMENT.md`.
