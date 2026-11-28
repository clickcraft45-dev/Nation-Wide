import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OrderDto } from "@nationwide/shared-types";

const post = vi.fn().mockResolvedValue({});
vi.mock("@/lib/api-client", () => ({
  apiClient: { post: (...args: unknown[]) => post(...args) },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import { ForceCancelDialog, refundableOf } from "./force-cancel-dialog";

describe("refundableOf", () => {
  it("is what was paid less what already went back, and nothing on an unpaid order", () => {
    expect(refundableOf({ paidAt: "2026-11-20T10:00:00Z", paidAmount: 4400, refundedAmount: 400 })).toBe(4000);
    expect(refundableOf({ paidAt: null, paidAmount: 4400, refundedAmount: null })).toBe(0);
  });
});

describe("ForceCancelDialog", () => {
  const order = {
    id: "order-7f3",
    status: "IN_TRANSIT",
    paidAt: "2026-11-20T10:00:00Z",
    paidAmount: 4400,
    refundedAmount: null,
  } as unknown as OrderDto;

  it("sends the reason and refund, keeping the rest as the charge", async () => {
    const onDone = vi.fn();
    render(<ForceCancelDialog order={order} onDone={onDone} trigger={<button>Cancel in transit</button>} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel in transit" }));

    const refund = screen.getByLabelText("Refund to the customer (₹)");
    expect(refund).toHaveValue(4400);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Customer recalled the parcel" } });
    fireEvent.change(refund, { target: { value: "3900" } });
    expect(screen.getByText(/kept as cancellation charges ₹500/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(post).toHaveBeenCalledWith("/admin/orders/order-7f3/force-cancel", {
      reason: "Customer recalled the parcel",
      refundAmount: 3900,
    });
    expect(onDone).toHaveBeenCalled();
  });

  it("refuses a refund above what was paid", async () => {
    post.mockClear();
    render(<ForceCancelDialog order={order} onDone={vi.fn()} trigger={<button>Cancel in transit</button>} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel in transit" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Recalled" } });
    fireEvent.change(screen.getByLabelText("Refund to the customer (₹)"), { target: { value: "5000" } });
    await userEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(screen.getByText("The refund cannot be more than the ₹4,400 paid.")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
