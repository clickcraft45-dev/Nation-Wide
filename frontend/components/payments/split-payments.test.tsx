import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OrderDto } from "@nationwide/shared-types";

vi.mock("@/lib/api-client", () => ({ apiClient: { get: vi.fn().mockResolvedValue([]) } }));

import { describeOrderPayment, matchesMethod } from "./payment-method-label";
import { MarkPaidDialog } from "./mark-paid-dialog";

const split = {
  paymentMethod: "UPI" as const,
  paymentSplits: [
    { method: "CASH" as const, amount: 2000 },
    { method: "UPI" as const, amount: 2400 },
  ],
};
const cashOnly = { paymentMethod: "CASH" as const, paymentSplits: null };

describe("payment method labels and filters", () => {
  it("spells a split out part by part", () => {
    expect(describeOrderPayment(split)).toBe("Cash ₹2,000 + UPI ₹2,400");
    expect(describeOrderPayment(cashOnly)).toBe("Cash");
    expect(describeOrderPayment({ paymentMethod: null, paymentSplits: null })).toBe("—");
  });

  it("counts a split under every method in it, and under Split", () => {
    expect(matchesMethod(split, "CASH")).toBe(true);
    expect(matchesMethod(split, "UPI")).toBe(true);
    expect(matchesMethod(split, "BANK_TRANSFER")).toBe(false);
    expect(matchesMethod(split, "SPLIT")).toBe(true);
    expect(matchesMethod(cashOnly, "SPLIT")).toBe(false);
    expect(matchesMethod(cashOnly, "CASH")).toBe(true);
  });
});

describe("MarkPaidDialog split", () => {
  // jsdom has no layout, so no scrollIntoView; every real browser does (as in select.test.tsx).
  Element.prototype.scrollIntoView = vi.fn();

  const order = { id: "order-1abc", paidAmount: null, customerName: "Ravi Kumar", shipments: [] } as unknown as OrderDto;

  it("records the parts once they add up to the amount", async () => {
    const onConfirm = vi.fn();
    render(<MarkPaidDialog order={order} onConfirm={onConfirm} trigger={<button>Mark Paid</button>} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark Paid" }));

    await userEvent.type(screen.getByLabelText("Amount"), "4400");
    await userEvent.click(screen.getByRole("combobox", { name: "Payment method" }));
    await userEvent.pointer({
      keys: "[MouseLeft>]",
      target: screen.getByRole("option", { name: "Split (more than one method)" }),
    });
    const confirm = screen.getByRole("button", { name: "Confirm paid" });
    expect(confirm).toBeDisabled();

    // Typing one part fills the other with what is left.
    await userEvent.type(screen.getByLabelText("Amount (₹)", { selector: "#split-amount-0" }), "2000");
    expect(screen.getByLabelText("Amount (₹)", { selector: "#split-amount-1" })).toHaveValue(2400);
    expect(screen.getByRole("status")).toHaveTextContent("Adds up to ₹4,400.");
    expect(confirm).toBeEnabled();

    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 4400,
        method: "UPI",
        payments: [
          { method: "CASH", amount: 2000, reference: undefined },
          { method: "UPI", amount: 2400, reference: undefined },
        ],
      }),
    );
  });
});
