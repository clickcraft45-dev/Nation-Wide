import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/components/shipment/use-item-catalog", async (orig) => ({
  ...(await orig<typeof import("@/components/shipment/use-item-catalog")>()),
  useItemCatalog: () => [],
}));
const post = vi
  .fn()
  .mockResolvedValue({ id: "inv-1", invoiceNumber: "NW/2026-27/00058" });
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
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

import { GstInvoiceBuilder } from "./gst-invoice-builder";

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function fillConsignee() {
  fireEvent.change(screen.getByLabelText("Name", { selector: "#gb-ce-name" }), {
    target: { value: "Sravani Kolli" },
  });
  type("Country", "Australia");
}

describe("GstInvoiceBuilder", () => {
  it("issues a GST invoice billed to typed details, with the shipment, and downloads it", async () => {
    const onIssued = vi.fn();
    render(<GstInvoiceBuilder customers={[]} onIssued={onIssued} />);

    // Entering the billed-to details is the default: no customer account is needed.
    fireEvent.change(
      screen.getByLabelText("Name", { selector: "#gb-bill-name" }),
      {
        target: { value: "Lakshmi Narayana" },
      },
    );
    fireEvent.change(
      screen.getByLabelText("Legal name (optional)", {
        selector: "#gb-bill-legal",
      }),
      {
        target: { value: "L N Traders Pvt Ltd" },
      },
    );
    fireEvent.change(
      screen.getByLabelText("Phone (optional)", { selector: "#gb-bill-phone" }),
      {
        target: { value: "+91 98480 22338" },
      },
    );
    fillConsignee();
    type("AWB number (optional)", "1Z84W7E60412938871");
    type("Carrier (optional)", "UPS");
    type("Amount (₹, including GST)", "9440");

    await userEvent.click(
      screen.getByRole("button", { name: /Issue GST invoice/ }),
    );
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [path, body] = post.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(path).toBe("/admin/invoices/custom");
    expect(body).toMatchObject({
      customerId: undefined,
      billTo: {
        name: "Lakshmi Narayana",
        legalName: "L N Traders Pvt Ltd",
        phone: "+91 98480 22338",
        gstin: null,
      },
      grossAmount: 9440,
      shipment: {
        consignee: { name: "Sravani Kolli", country: "Australia" },
        awbNumber: "1Z84W7E60412938871",
        carrier: "UPS",
        countryOfOrigin: "INDIA",
      },
    });
    // The sender is not part of the tax invoice.
    expect(
      (body.shipment as Record<string, unknown>).consignor,
    ).toBeUndefined();
    // An empty box is not sent.
    expect(body.boxes).toBeUndefined();
    await waitFor(() =>
      expect(getBlob).toHaveBeenCalledWith("/admin/invoices/inv-1/pdf"),
    );
    expect(onIssued).toHaveBeenCalled();
  });

  it("sends the consignee's document, and stops a GSTIN that is the wrong shape", async () => {
    post.mockClear();
    render(<GstInvoiceBuilder customers={[]} onIssued={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name", { selector: "#gb-bill-name" }), {
      target: { value: "Lakshmi Narayana" },
    });
    fillConsignee();
    type("Amount (₹, including GST)", "9440");

    type("Document (optional)", "36AAPFS48");
    await userEvent.click(screen.getByRole("button", { name: /Issue GST invoice/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("The consignee's GSTIN should be 15 characters");
    expect(post).not.toHaveBeenCalled();

    type("Document (optional)", "36aapfs4821k1z3");
    await userEvent.click(screen.getByRole("button", { name: /Issue GST invoice/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const body = post.mock.calls[0][1] as { shipment: { consignee: Record<string, unknown> } };
    expect(body.shipment.consignee).toMatchObject({ idLabel: "GSTIN", idNumber: "36AAPFS4821K1Z3" });
  });

  it("folds its form away when collapsed, keeping the header and its controls", async () => {
    const onToggleCollapse = vi.fn();
    render(
      <GstInvoiceBuilder
        customers={[]}
        onIssued={vi.fn()}
        panel={{ collapsed: true, enlarged: false, onToggleCollapse, onToggleEnlarge: vi.fn() }}
      />,
    );
    expect(screen.getByText("GST invoice builder")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Issue GST invoice/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Expand GST invoice builder" }));
    expect(onToggleCollapse).toHaveBeenCalled();
  });

  it("asks who the invoice is billed to before issuing", async () => {
    post.mockClear();
    render(<GstInvoiceBuilder customers={[]} onIssued={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: /Issue GST invoice/ }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter who the invoice is billed to.",
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("builds a freight bill with its own details and a named charge column", async () => {
    post.mockClear();
    render(<GstInvoiceBuilder customers={[]} onIssued={vi.fn()} />);
    fireEvent.change(
      screen.getByLabelText("Name", { selector: "#gb-bill-name" }),
      {
        target: { value: "Global Logistics Solutions" },
      },
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Freight bill (shipment list)" }),
    );
    // No consignee is asked for on a freight bill, and the table is already open.
    expect(screen.queryByText("Consignee (receiver)")).toBeNull();
    fireEvent.change(screen.getByLabelText("HSN code (optional)"), {
      target: { value: "9968" },
    });
    fireEvent.change(screen.getByLabelText("Bank name"), {
      target: { value: "HDFC Bank Ltd" },
    });
    fireEvent.change(screen.getByLabelText("IFSC code"), {
      target: { value: "hdfc0009410" },
    });
    fireEvent.change(screen.getByLabelText("New charge column name"), {
      target: { value: "US Inbound Fee" },
    });
    await userEvent.click(screen.getByRole("button", { name: /Add column/ }));
    fireEvent.change(screen.getByLabelText("AWB number, row 1"), {
      target: { value: "392514668539" },
    });
    fireEvent.change(screen.getByLabelText("Pieces, row 1"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByLabelText("Amount, row 1"), {
      target: { value: "16055" },
    });
    fireEvent.change(screen.getByLabelText("US Inbound Fee, row 1"), {
      target: { value: "213" },
    });

    await userEvent.click(
      screen.getByRole("button", { name: /Issue GST invoice/ }),
    );
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    expect(body).toMatchObject({
      billTo: { name: "Global Logistics Solutions" },
      shipment: {
        layout: "FREIGHT_BILL",
        hsnCode: "9968",
        bank: { name: "HDFC Bank Ltd", ifsc: "HDFC0009410" },
        extraColumns: ["US Inbound Fee"],
        consignee: null,
        scheduleColumns: [
          "awb",
          "date",
          "destination",
          "pieces",
          "weight",
          "amount",
          "customsDuty",
          "fsc",
        ],
      },
    });
    expect((body.lines as Record<string, unknown>[])[0]).toMatchObject({
      awbNumber: "392514668539",
      pieces: 4,
      amount: 16055,
      extras: [213],
    });
  });

  it("sends only the shipment-table columns that were ticked", async () => {
    post.mockClear();
    render(<GstInvoiceBuilder customers={[]} onIssued={vi.fn()} />);
    fireEvent.change(
      screen.getByLabelText("Name", { selector: "#gb-bill-name" }),
      {
        target: { value: "Ravi Teja" },
      },
    );
    fillConsignee();

    await userEvent.click(
      screen.getByRole("button", { name: /Bill a list of shipments instead/ }),
    );
    // Switch off everything except AWB No., Destination and Amount.
    for (const label of [
      "Date",
      "Pcs",
      "Network",
      "D/S",
      "Weight",
      "Customs Duty",
      "PSS",
      "FSC",
    ]) {
      await userEvent.click(screen.getByRole("checkbox", { name: label }));
    }
    fireEvent.change(screen.getByLabelText("AWB number, row 1"), {
      target: { value: "TS4232467" },
    });
    fireEvent.change(screen.getByLabelText("Amount, row 1"), {
      target: { value: "5000" },
    });

    await userEvent.click(
      screen.getByRole("button", { name: /Issue GST invoice/ }),
    );
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    expect(body.grossAmount).toBeUndefined();
    expect(body.lines).toHaveLength(1);
    expect(body).toMatchObject({
      shipment: { scheduleColumns: ["awb", "destination", "amount"] },
    });
  });
});
