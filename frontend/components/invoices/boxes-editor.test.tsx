import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("@/components/shipment/use-item-catalog", async (orig) => ({
  ...(await orig<typeof import("@/components/shipment/use-item-catalog")>()),
  useItemCatalog: () => [
    { id: "c1", name: "Steel masala box sets", category: "Kitchenware", hsCode: "7323", defaultUnitValue: 850 },
  ],
}));

import { BoxesEditor, boxesValue, boxesWeight, emptyBox, toBoxesPayload, type BoxForm } from "./boxes-editor";

const BOXES: BoxForm[] = [
  {
    weightKg: "21.8",
    dimensions: " 61*42*24 ",
    items: [
      { description: "Steel masala box sets", quantity: "2", rate: "850" },
      { description: "  ", quantity: "", rate: "" },
    ],
  },
  { weightKg: "9.4", dimensions: "", items: [{ description: "Cotton sarees", quantity: "4", rate: "1,200" }] },
];

describe("boxes payload", () => {
  it("drops blank item rows, trims sizes and reads Indian-grouped numbers", () => {
    expect(toBoxesPayload(BOXES)).toEqual([
      {
        weightKg: 21.8,
        dimensions: "61*42*24",
        items: [{ description: "Steel masala box sets", quantity: 2, rate: 850 }],
      },
      { weightKg: 9.4, dimensions: null, items: [{ description: "Cotton sarees", quantity: 4, rate: 1200 }] },
    ]);
  });

  it("adds up weight and declared value", () => {
    expect(boxesWeight(BOXES)).toBeCloseTo(31.2);
    expect(boxesValue(BOXES)).toBe(6500);
  });
});

describe("BoxesEditor", () => {
  it("lets an optional box be removed, and adds boxes", async () => {
    const onChange = vi.fn();
    render(<BoxesEditor idPrefix="t" boxes={[emptyBox()]} onChange={onChange} minBoxes={0} />);

    await userEvent.click(screen.getByRole("button", { name: "Remove box 1" }));
    expect(onChange).toHaveBeenLastCalledWith([]);

    await userEvent.click(screen.getByRole("button", { name: /Add box/ }));
    expect(onChange).toHaveBeenLastCalledWith([emptyBox(), emptyBox()]);
  });

  it("keeps the one required box on a customs invoice", () => {
    render(<BoxesEditor idPrefix="t" boxes={[emptyBox()]} onChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Remove box 1" })).not.toBeInTheDocument();
  });

  it("suggests the Items List and fills an item's usual rate", async () => {
    const onChange = vi.fn();
    render(<BoxesEditor idPrefix="t" boxes={[emptyBox()]} onChange={onChange} />);
    const description = screen.getByLabelText("Box 1 item 1 description");
    const list = description.getAttribute("list");
    expect(document.querySelector(`datalist[id="${list}"] option`)).toHaveAttribute("value", "Steel masala box sets");

    // A picked suggestion arrives as one change event with the whole name.
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(description, { target: { value: "Steel masala box sets" } });
    expect(onChange).toHaveBeenLastCalledWith([
      { ...emptyBox(), items: [{ description: "Steel masala box sets", quantity: "", rate: "850" }] },
    ]);
  });
});
