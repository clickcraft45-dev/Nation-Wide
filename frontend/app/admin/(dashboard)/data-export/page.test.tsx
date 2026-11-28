import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataExportSummaryDto } from "@nationwide/shared-types";

const summary: DataExportSummaryDto = {
  datasets: [
    { key: "orders", label: "Orders", group: "Orders and shipping", description: "Every order.", dated: true, count: 1284 },
    { key: "customers", label: "Customers", group: "People", description: "Every customer.", dated: false, count: 317 },
    { key: "invoices", label: "GST invoices", group: "Money", description: "Every invoice.", dated: true, count: 962 },
  ],
};
const get = vi.fn().mockResolvedValue(summary);
const getBlob = vi.fn().mockResolvedValue({ blob: new Blob(["x"]) });
vi.mock("@/lib/api-client", () => ({
  ApiError: class extends Error {},
  apiClient: { get: (p: string) => get(p), getBlob: (p: string) => getBlob(p) },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock("@/lib/utils/download-blob", () => ({ downloadBlob: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import AdminDataExportPage from "./page";

describe("Data export page", () => {
  it("downloads every dataset for all time, less any unticked", async () => {
    render(<AdminDataExportPage />);
    expect(await screen.findByText("1,284")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/admin/data-export");
    expect(screen.getByText("3 sheets · 2,563 rows")).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText(/Customers/));
    expect(screen.getByText("2 sheets · 2,246 rows")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Download Excel/ }));
    await waitFor(() =>
      expect(getBlob).toHaveBeenCalledWith("/admin/data-export/download?datasets=orders,invoices"),
    );
  });

  it("counts and downloads for a date range when one is chosen", async () => {
    get.mockClear();
    render(<AdminDataExportPage />);
    await screen.findByText("1,284");
    await userEvent.click(screen.getByRole("button", { name: "Date range" }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(expect.stringMatching(/^\/admin\/data-export\?from=\d{4}-04-01&to=/)));
    // A list exported whole says so.
    expect(await screen.findByText("whole list")).toBeInTheDocument();
  });
});
