import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PickupRequestDto } from "@nationwide/shared-types";

const get = vi.fn();
const postForm = vi.fn();
const showToast = vi.fn();
vi.mock("@/lib/api-client", () => ({
  apiClient: {
    get: (...a: unknown[]) => get(...a),
    postForm: (...a: unknown[]) => postForm(...a),
  },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));

import { SignatureStep } from "./pickup-signature";

// jsdom draws nothing: a canvas context that accepts every call, a PNG on export, and the two
// browser APIs the pad leans on.
beforeAll(() => {
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback) {
    callback(new Blob(["png"], { type: "image/png" }));
  };
  HTMLElement.prototype.setPointerCapture = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});

const pickup = {
  id: "pr-1",
  pickupContactName: "Sravani Kolli",
  payableAmount: 3857.79,
  signature: null,
} as unknown as PickupRequestDto;

function signOnPad() {
  const pad = screen.getByRole("img", { name: /signature box/i });
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: 20, clientY: 40, pointerType: "touch" });
  for (const x of [40, 70, 110, 150]) {
    fireEvent.pointerMove(pad, { pointerId: 1, clientX: x, clientY: 40 + (x % 20), pointerType: "touch" });
  }
  fireEvent.pointerUp(pad, { pointerId: 1, pointerType: "touch" });
}

describe("SignatureStep", () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue({
      terms: "By signing below I confirm that:\n4. I agree to pay Rs 3,857.79 for this shipment, including GST.",
      amount: 3857.79,
      currency: "INR",
    });
    postForm.mockReset();
    showToast.mockReset();
  });

  it("opens a white signing screen with the terms, and saves what the customer draws", async () => {
    const onChange = vi.fn();
    postForm.mockResolvedValue({ ...pickup, signature: { signedByName: "Sravani Kolli" } });
    render(<SignatureStep apiBase="/partner/pickup-requests" pickup={pickup} onChange={onChange} atWarehouse={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Customer signs" }));

    expect(await screen.findByText(/I agree to pay Rs 3,857.79/)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/partner/pickup-requests/pr-1/signature-terms");
    expect(screen.getByLabelText("Name of the person signing")).toHaveValue("Sravani Kolli");
    const accept = screen.getByRole("button", { name: "Accept and sign" });
    expect(accept).toBeDisabled();

    signOnPad();
    expect(accept).toBeEnabled();
    fireEvent.click(accept);

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [path, form] = postForm.mock.calls[0] as [string, FormData];
    expect(path).toBe("/partner/pickup-requests/pr-1/signature");
    expect(form.get("signedByName")).toBe("Sravani Kolli");
    expect(form.get("file")).toBeInstanceOf(Blob);
    expect(showToast).toHaveBeenCalledWith({ variant: "success", title: "Signature saved" });
  });

  it("asks for a real signature rather than a tap", async () => {
    render(<SignatureStep apiBase="/partner/pickup-requests" pickup={pickup} onChange={vi.fn()} atWarehouse={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Customer signs" }));
    await screen.findByText(/I agree to pay/);

    const pad = screen.getByRole("img", { name: /signature box/i });
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: 20, clientY: 40 });
    fireEvent.pointerUp(pad, { pointerId: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Accept and sign" }));

    expect(await screen.findByText(/too short to be a signature/)).toBeInTheDocument();
    expect(postForm).not.toHaveBeenCalled();
  });

  it("keeps the pad open and says so when the signature is not saved", async () => {
    postForm.mockRejectedValue(new Error("offline"));
    render(<SignatureStep apiBase="/admin/pickup-requests" pickup={pickup} onChange={vi.fn()} atWarehouse />);
    expect(screen.getByText(/Turn the screen to the customer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Customer signs" }));
    await screen.findByText(/I agree to pay/);

    signOnPad();
    fireEvent.click(screen.getByRole("button", { name: "Accept and sign" }));

    expect(await screen.findByText(/signature was not saved/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("asks for a new signature when the price changed after signing", async () => {
    get.mockImplementation((path: string) =>
      path.endsWith("/signature")
        ? Promise.resolve({ url: "https://s3.example/sig.png", terms: "", signedByName: "Sravani Kolli" })
        : Promise.resolve({ terms: "t", amount: 1, currency: "INR" }),
    );
    render(
      <SignatureStep
        apiBase="/partner/pickup-requests"
        pickup={{
          ...pickup,
          signature: {
            signedByName: "Sravani Kolli",
            signedAt: "2026-12-03T09:12:00.000Z",
            amount: 3621.79,
            stale: true,
          },
        }}
        onChange={vi.fn()}
        atWarehouse={false}
      />,
    );

    expect(screen.getByText(/The price changed to ₹3,857.79 after this signature/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask the customer to sign again" })).toBeInTheDocument();
    expect(await screen.findByAltText("Signature of Sravani Kolli")).toHaveAttribute("src", "https://s3.example/sig.png");
  });
});
