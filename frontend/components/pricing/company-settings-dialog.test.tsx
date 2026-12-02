import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanySettingsDto } from "@nationwide/shared-types";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  postForm: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  apiClient: api,
  errorMessage: (_err: unknown, fallback: string) => fallback,
}));

const showToast = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));

import { CompanySettingsDialog } from "./company-settings-dialog";

const template: CompanySettingsDto = {
  id: "5b1c8f0e-3f7a-4d0e-9a59-0c2b7a1e6d41",
  name: "Default",
  isActive: true,
  companyName: "NationWide Logistics",
  tagline: null,
  logoUrl: null,
  primaryColor: "#7F1020",
  website: null,
  supportEmail: null,
  supportPhone: null,
  address: "Plot 14, Madhapur, Hyderabad",
  termsAndConditions: null,
  footerNotes: null,
  insuranceDisclaimer: null,
  legalDisclaimer: null,
  restrictedItemsNotice: null,
  gstin: "36AABCU9603R1ZM",
  legalName: "NationWide Logistics Pvt Ltd",
  stateName: "Telangana",
  stateCode: "36",
  sacCode: "996812",
  upiId: null,
  upiPayeeName: null,
  cancellationBaseFee: 500,
  cancellationPerKmFee: 0,
  warehouseLatitude: null,
  warehouseLongitude: null,
  updatedAt: "2026-11-30T10:00:00.000Z",
} as CompanySettingsDto;

describe("CompanySettingsDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue([template]);
    api.patch.mockImplementation(async (_path: string, body: Partial<CompanySettingsDto>) => ({
      ...template,
      ...body,
    }));
  });

  async function openDialog() {
    const user = userEvent.setup();
    render(<CompanySettingsDialog trigger={<button type="button">Document brand</button>} />);
    await user.click(screen.getByRole("button", { name: "Document brand" }));
    await screen.findByLabelText("Company Name");
    return user;
  }

  it("lets the admin edit a field and saves it", async () => {
    const user = await openDialog();
    const tagline = screen.getByLabelText("Tagline");
    await user.type(tagline, "Delivering trust");
    expect(tagline).toHaveValue("Delivering trust");

    await user.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch.mock.calls[0][1]).toMatchObject({ tagline: "Delivering trust" });
  });

  it("clears a field the admin emptied instead of keeping the old value", async () => {
    api.get.mockResolvedValue([{ ...template, tagline: "Old tagline" }]);
    const user = await openDialog();
    await user.clear(screen.getByLabelText("Tagline"));
    await user.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch.mock.calls[0][1]).toHaveProperty("tagline", null);
  });

  it("shows the load error instead of vanishing when templates fail to load", async () => {
    api.get.mockRejectedValue(new Error("network"));
    const user = userEvent.setup();
    render(<CompanySettingsDialog trigger={<button type="button">Document brand</button>} />);
    await user.click(screen.getByRole("button", { name: "Document brand" }));
    expect(await screen.findByText("Couldn't load the brand templates.")).toBeInTheDocument();
  });
});
