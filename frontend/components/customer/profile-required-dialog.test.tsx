import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const get = vi.fn();
const patch = vi.fn();
vi.mock("@/lib/api-client", () => ({
  apiClient: { get: (...a: unknown[]) => get(...a), patch: (...a: unknown[]) => patch(...a) },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));

import { ProfileRequiredDialog, hasRealPhone } from "./profile-required-dialog";

describe("ProfileRequiredDialog", () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset().mockResolvedValue({});
  });

  it("treats the Google placeholder as no phone", () => {
    expect(hasRealPhone("google:1234")).toBe(false);
    expect(hasRealPhone("+919876543210")).toBe(true);
  });

  it("asks a Google sign-up for both phone and address, and saves them", async () => {
    get.mockResolvedValue({ phone: "google:1234", address: null });
    render(<ProfileRequiredDialog />);

    expect(await screen.findByText("Complete your profile")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Address"), {
      target: { value: "Flat 302, Sai Residency, Kukatpally, Hyderabad 500072" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    // The phone is still missing: nothing is saved yet.
    expect(screen.getByText("Enter your full mobile number.")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it("asks only for the address when the phone is already real", async () => {
    get.mockResolvedValue({ phone: "+919876543210", address: "  " });
    render(<ProfileRequiredDialog />);

    expect(await screen.findByText("Add your address")).toBeInTheDocument();
    expect(screen.queryByLabelText("Mobile number")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "Plot 12, Begumpet, Hyderabad 500016" } });
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(patch).toHaveBeenCalledWith("/customers/me", { address: "Plot 12, Begumpet, Hyderabad 500016" });
  });

  it("does not show for a complete profile", async () => {
    get.mockResolvedValue({ phone: "+919876543210", address: "Plot 12, Begumpet, Hyderabad 500016" });
    render(<ProfileRequiredDialog />);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
