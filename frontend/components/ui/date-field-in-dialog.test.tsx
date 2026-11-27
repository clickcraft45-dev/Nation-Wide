import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, DialogContent } from "./dialog";
import { DateField } from "./date-field";

/**
 * The reschedule bug: a modal dialog sets pointer-events:none on <body>, and the calendar is
 * portalled there, so its days could not be clicked inside any dialog. userEvent refuses to click
 * an element with pointer-events:none, exactly as a browser ignores it.
 */
function Harness({ onChange }: { onChange: (v: string) => void }) {
  const [value, setValue] = useState("2026-11-27");
  return (
    <Dialog open>
      <DialogContent title="Reschedule pickup">
        <DateField
          id="day"
          title="New pickup day"
          value={value}
          onChange={(v) => {
            setValue(v);
            onChange(v);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

describe("DateField inside a dialog", () => {
  it("lets a day be picked", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.click(document.getElementById("day")!);
    await userEvent.click(screen.getByRole("gridcell", { name: /30 Nov, 2026/ }));

    expect(onChange).toHaveBeenCalledWith("2026-11-30");
    // The dialog is still open: picking a day is not a click outside it.
    expect(screen.getByRole("dialog", { name: "Reschedule pickup" })).toBeInTheDocument();
  });
});
