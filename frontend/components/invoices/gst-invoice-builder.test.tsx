import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/components/shipment/use-item-catalog", async (orig) => ({
  ...(await orig<typeof import("@/components/shipment/use-item-catalog")>()),
  useItemCatalog: () => [],
}));
const post = vi.fn().mockResolvedValue({ id: "inv-1", invoiceNumber: "NW/2026-27/00058" });
const getBlob = vi.fn().mockResolvedValue({ blob: new Blob(["%PDF"]) });
vi.mock("@/lib/api-client", () => ({
  ApiError: class extends Error {},
  apiClient: {
    post: (...a: unknown[]) => post(...a),
    getBlob: (...a: unknown[]) => getBlob(...a),
    get: vi.fn().mockResolvedValue([]),
  },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock("@/lib/utils/download-blob", () => ({ downloadBlob: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import { GstInvoiceBuilder } from "./gst-invoice-builder";

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("GstInvoiceBuilder", () => {
  it("issues a GST invoice billed to typed details, with the shipment, and downloads it", async () => {
    const onIssued = vi.fn();
    render(<GstInvoiceBuilder customers={[]} onIssued={onIssued} />);

    await userEvent.click(screen.getByRole("button", { name: "Type details" }));
    fireEvent.change(screen.getByLabelText("Name", { selector: "#gb-bill-name" }), {
      target: { value: "Lakshmi Narayana" },
    });
    fireEvent.change(screen.getByLabelText("Phone", { selector: "#gb-bill-phone" }), {
      target: { value: "+91 98480 22338" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Same as billed to" }));
    expect(screen.getByLabelText("Name", { selector: "#gb-cr-name" })).toHaveValue("Lakshmi Narayana");

    fireEvent.change(screen.getByLabelText("Name", { selector: "#gb-ce-name" }), {
      target: { value: "Sravani Kolli" },
    });
    type("Country", "Australia");
    type("AWB number (optional)", "1Z84W7E60412938871");
    type("Carrier (optional)", "UPS");
    type("Amount (₹, including GST)", "9440");

    await userEvent.click(screen.getByRole("button", { name: /Issue GST invoice/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [path, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe("/admin/invoices/custom");
    expect(body).toMatchObject({
      customerId: undefined,
      billTo: { name: "Lakshmi Narayana", phone: "+91 98480 22338", gstin: null },
      grossAmount: 9440,
      shipment: {
        consignor: { name: "Lakshmi Narayana", phone: "+91 98480 22338" },
        consignee: { name: "Sravani Kolli", country: "Australia" },
        awbNumber: "1Z84W7E60412938871",
        carrier: "UPS",
        countryOfOrigin: "INDIA",
      },
    });
    // An empty box is not sent.
    expect(body.boxes).toBeUndefined();
    await waitFor(() => expect(getBlob).toHaveBeenCalledWith("/admin/invoices/inv-1/pdf"));
    expect(onIssued).toHaveBeenCalled();
  });

  it("asks for the customer before issuing", async () => {
    post.mockClear();
    render(<GstInvoiceBuilder customers={[]} onIssued={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: /Issue GST invoice/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Pick the customer the invoice is billed to.");
    expect(post).not.toHaveBeenCalled();
  });
});
