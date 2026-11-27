import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api-client", () => ({
  apiClient: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
  errorMessage: (_err: unknown, fallback: string) => fallback,
}));
const showToast = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));

import { ForceDeleteDialog } from "./force-delete-dialog";

describe("ForceDeleteDialog", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it("shows what goes and what stays, and deletes only once the name is typed", async () => {
    get.mockResolvedValue({
      id: "cust-1",
      name: "Ravi Kumar",
      confirmWith: "Ravi Kumar",
      erased: { orders: 4, quotes: 5, pickups: 4, shipments: 4, receipts: 3, onlinePayments: 0, reviews: 1, photos: 6 },
      invoicesKept: 3,
    });
    post.mockResolvedValue({});
    const onDeleted = vi.fn();
    render(<ForceDeleteDialog kind="customer" id="cust-1" onDeleted={onDeleted} trigger={<button>Force delete</button>} />);

    await userEvent.click(screen.getByRole("button", { name: "Force delete" }));
    expect(get).toHaveBeenCalledWith("/customers/cust-1/force-delete");
    expect(await screen.findByText("4 orders")).toBeInTheDocument();
    expect(screen.getByText(/3 GST invoices are kept/)).toBeInTheDocument();

    const confirm = screen.getAllByRole("button", { name: "Force delete" }).at(-1)!;
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), "ravi");
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), " kumar");
    expect(confirm).toBeEnabled();

    await userEvent.click(confirm);
    expect(post).toHaveBeenCalledWith("/customers/cust-1/force-delete", { confirm: "ravi kumar" });
    expect(onDeleted).toHaveBeenCalled();
  });

  it("tells the admin what happens to a partner's pickups and records", async () => {
    get.mockResolvedValue({
      id: "p-1",
      name: "Suresh Yadav",
      role: "PICKUP_PARTNER",
      confirmWith: "Suresh Yadav",
      auditEntries: 12,
      activePickupsReturned: 2,
      recordsReattributed: 0,
    });
    render(<ForceDeleteDialog kind="staff" id="p-1" onDeleted={vi.fn()} trigger={<button>Force delete</button>} />);
    await userEvent.click(screen.getByRole("button", { name: "Force delete" }));

    expect(get).toHaveBeenCalledWith("/admin/users/p-1/force-delete");
    expect(await screen.findByText("12 activity log entries")).toBeInTheDocument();
    expect(screen.getByText(/2 pickups they were still on go back to the assignment queue/)).toBeInTheDocument();
  });
});
