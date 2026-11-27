import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PickupChecklist } from "./pickup-checklist";

const notYet = {
  parcelPackedProperly: null,
  weightVerifiedFlag: null,
  restrictedItemsChecked: null,
  documentsVerified: null,
  isFragile: null,
  insuranceRequired: null,
  acceptanceRemarks: null,
};

describe("PickupChecklist", () => {
  it("shows nothing before the partner completes the pickup", () => {
    const { container } = render(<PickupChecklist pickup={notYet} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("puts fragile and insurance first, then what was and was not ticked, then remarks", () => {
    render(
      <PickupChecklist
        pickup={{
          parcelPackedProperly: true,
          weightVerifiedFlag: true,
          restrictedItemsChecked: false,
          documentsVerified: true,
          isFragile: true,
          insuranceRequired: true,
          acceptanceRemarks: "Glass jars, double boxed",
        }}
      />,
    );
    expect(screen.getByRole("list", { name: "Handling" })).toHaveTextContent("Fragile, handle with care");
    expect(screen.getByRole("list", { name: "Handling" })).toHaveTextContent("Insurance required");
    expect(screen.getByText("Restricted items checked").closest("li")).toHaveTextContent("Not ticked");
    expect(screen.getByText("Parcel packed properly").closest("li")).not.toHaveTextContent("Not ticked");
    expect(screen.getByText("Glass jars, double boxed")).toBeInTheDocument();
  });

  it("says plainly when the parcel is not fragile", () => {
    render(<PickupChecklist pickup={{ ...notYet, parcelPackedProperly: true, isFragile: false, insuranceRequired: false }} />);
    expect(screen.queryByRole("list", { name: "Handling" })).not.toBeInTheDocument();
    expect(screen.getByText("Not fragile")).toBeInTheDocument();
  });
});
