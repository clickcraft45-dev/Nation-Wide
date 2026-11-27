import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PackagesEditor, fromUnit, toUnit, type PackageForm } from "./packages-editor";

describe("unit conversion", () => {
  it("stores pounds as kilograms and inches or metres as centimetres", () => {
    expect(fromUnit("10", "weight", "lb", "cm")).toBe("4.536");
    expect(fromUnit("24", "length", "kg", "in")).toBe("60.96");
    expect(fromUnit("0.61", "length", "kg", "m")).toBe("61");
    expect(fromUnit("21.8", "weight", "kg", "cm")).toBe("21.8");
  });

  it("shows stored values in the chosen unit, and leaves blanks and half-typed text alone", () => {
    expect(toUnit("4.536", "weight", "lb", "cm")).toBe("10");
    expect(toUnit("60.96", "length", "kg", "in")).toBe("24");
    expect(toUnit("", "weight", "lb", "cm")).toBe("");
    expect(fromUnit("abc", "weight", "lb", "cm")).toBe("abc");
  });
});

describe("PackagesEditor units", () => {
  function Harness({ onChange }: { onChange: (v: PackageForm[]) => void }) {
    const [value, setValue] = useState<PackageForm[]>([{ weightKg: "", lengthCm: "", widthCm: "", heightCm: "" }]);
    return (
      <PackagesEditor
        value={value}
        requireDimensions={false}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
    );
  }

  it("takes a weight in lb and sizes in inches, storing kg and cm", async () => {
    localStorage.clear();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.click(screen.getByRole("button", { name: "lb" }));
    await userEvent.click(screen.getByRole("button", { name: "inches" }));
    fireEvent.change(screen.getByLabelText("Weight (lb)"), { target: { value: "48" } });
    fireEvent.change(screen.getByLabelText(/Length \(in\)/), { target: { value: "24" } });

    const last = onChange.mock.calls.at(-1)![0][0] as PackageForm;
    expect(last.weightKg).toBe("21.772");
    expect(last.lengthCm).toBe("60.96");

    // Switching back shows the same box in kg.
    await userEvent.click(screen.getByRole("button", { name: "kg" }));
    expect(screen.getByLabelText("Weight (kg)")).toHaveValue(21.772);
  });
});
