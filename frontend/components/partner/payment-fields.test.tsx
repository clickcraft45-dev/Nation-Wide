import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PickupRequestDto } from "@nationwide/shared-types";

const patch = vi.fn();
vi.mock("@/lib/api-client", () => ({
  apiClient: { patch: (...args: unknown[]) => patch(...args) },
  errorMessage: (_err: unknown, fallback: string) => fallback,
}));

import { AmountToCollect, ApproverPicker, DoorAdjustment } from "./payment-fields";

const APPROVERS = [
  { id: "admin-1", name: "NW-official" },
  { id: "admin-2", name: "sujith cherukuri" },
];

function pickup(overrides: Partial<PickupRequestDto> = {}): PickupRequestDto {
  return {
    id: "pr-1",
    verifiedPrice: 122672,
    estimatedPrice: 122672,
    payableAmount: 122672,
    discountAmount: null,
    couponCode: null,
    doorDiscount: null,
    doorSurcharge: null,
    ...overrides,
  } as PickupRequestDto;
}

describe("ApproverPicker", () => {
  it("offers each admin as a button and no placeholder row", async () => {
    const onChange = vi.fn();
    render(<ApproverPicker id="t" approvers={APPROVERS} value="" onChange={onChange} hint="Ring an admin." />);

    expect(screen.queryByText(/Select the admin/)).not.toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["NW-official", "sujith cherukuri"]);

    await userEvent.click(screen.getByRole("radio", { name: "sujith cherukuri" }));
    expect(onChange).toHaveBeenCalledWith("admin-2");
  });

  it("marks the chosen admin", () => {
    render(<ApproverPicker id="t" approvers={APPROVERS} value="admin-1" onChange={vi.fn()} hint="h" />);
    expect(screen.getByRole("radio", { name: "NW-official" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "sujith cherukuri" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("DoorAdjustment", () => {
  beforeEach(() => patch.mockReset());

  it("adds an amount with a reason and the approving admin", async () => {
    const onChange = vi.fn();
    patch.mockResolvedValue(pickup({ payableAmount: 123172 }));
    render(<DoorAdjustment kind="surcharge" pickup={pickup()} apiBase="/partner/pickup-requests" approvers={APPROVERS} onChange={onChange} />);

    await userEvent.click(screen.getByRole("button", { name: "Add an amount" }));
    await userEvent.type(screen.getByLabelText("Rupees to add (₹)"), "500");
    expect(screen.getByText("Customer pays ₹1,23,172 instead of ₹1,22,672.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Reason"), "Extra carton");
    await userEvent.click(screen.getByRole("radio", { name: "NW-official" }));
    await userEvent.click(screen.getByRole("button", { name: "Add amount" }));

    expect(patch).toHaveBeenCalledWith("/partner/pickup-requests/pr-1/door-surcharge", {
      amount: 500,
      reason: "Extra carton",
      approvedByAdminId: "admin-1",
    });
    expect(onChange).toHaveBeenCalled();
  });

  it("will not save without an approving admin", async () => {
    render(<DoorAdjustment kind="surcharge" pickup={pickup()} apiBase="/x" approvers={APPROVERS} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Add an amount" }));
    await userEvent.type(screen.getByLabelText("Rupees to add (₹)"), "500");
    await userEvent.type(screen.getByLabelText("Reason"), "Extra carton");
    await userEvent.click(screen.getByRole("button", { name: "Add amount" }));

    expect(screen.getByText("Pick the admin who approved the amount.")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it("still takes a discount off, and refuses one that wipes out the price", async () => {
    patch.mockResolvedValue(pickup());
    render(<DoorAdjustment kind="discount" pickup={pickup()} apiBase="/x" approvers={APPROVERS} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Give a discount" }));
    const amount = screen.getByLabelText("Rupees off (₹)");
    await userEvent.type(amount, "122672");
    await userEvent.type(screen.getByLabelText("Reason"), "Regular customer");
    await userEvent.click(screen.getByRole("radio", { name: "NW-official" }));
    await userEvent.click(screen.getByRole("button", { name: "Apply discount" }));
    expect(screen.getByText(/The discount must be less than/)).toBeInTheDocument();

    await userEvent.clear(amount);
    await userEvent.type(amount, "22672");
    await userEvent.click(screen.getByRole("button", { name: "Apply discount" }));
    expect(patch).toHaveBeenCalledWith("/x/pr-1/door-discount", {
      amount: 22672,
      reason: "Regular customer",
      approvedByAdminId: "admin-1",
    });
  });
});

describe("AmountToCollect", () => {
  it("shows an amount added at pickup on top of the price", () => {
    render(
      <AmountToCollect
        pickup={pickup({
          payableAmount: 123172,
          doorSurcharge: { amount: 500, reason: "Extra carton", approvedByAdminName: "NW-official" },
        })}
      />,
    );
    expect(screen.getByText("₹1,23,172")).toBeInTheDocument();
    expect(screen.getByText("+₹500")).toBeInTheDocument();
    expect(screen.getByText(/Added at pickup/)).toHaveTextContent("approved by NW-official");
  });
});
