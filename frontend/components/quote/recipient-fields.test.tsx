import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SavedRecipientDto } from "@nationwide/shared-types";
import {
  emptyRecipient,
  matchSavedRecipient,
  RecipientFields,
  recipientFrom,
  toRecipientPayload,
  validateRecipient,
  type RecipientForm,
} from "./recipient-fields";

const ANITHA: SavedRecipientDto = {
  name: "Anitha Rao",
  phone: "+1 214 555 0142",
  addressLine1: "4521 Cedar Springs Rd",
  addressLine2: null,
  city: "Dallas",
  state: "TX",
  postalCode: "75219",
  country: "United States",
  lastItems: null,
};
const KIRAN: SavedRecipientDto = {
  ...ANITHA,
  name: "Kiran Shah",
  phone: "+44 20 7946 0958",
  addressLine1: "12 Baker St",
  city: "London",
  state: "London",
  postalCode: "NW1 6XE",
  country: "United Kingdom",
};
const ANITHA_TOO: SavedRecipientDto = {
  ...ANITHA,
  phone: "+1 312 555 0199",
  city: "Chicago",
  addressLine1: "9 Lake Shore Dr",
  postalCode: "60611",
};

describe("matchSavedRecipient", () => {
  it("fills a blank form from the name, ignoring case and spacing", () => {
    expect(matchSavedRecipient([ANITHA, KIRAN], emptyRecipient, "name", "  anitha   RAO")).toBe(ANITHA);
  });

  it("matches a phone by its digits", () => {
    expect(matchSavedRecipient([ANITHA, KIRAN], emptyRecipient, "phone", "442079460958")).toBe(KIRAN);
  });

  it("leaves a name shared by two consignees to the list", () => {
    expect(matchSavedRecipient([ANITHA, ANITHA_TOO], emptyRecipient, "name", "Anitha Rao")).toBeNull();
  });

  it("never overwrites an address being typed by hand", () => {
    const typing: RecipientForm = { ...emptyRecipient, addressLine1: "77 New Road" };
    expect(matchSavedRecipient([ANITHA], typing, "name", "Anitha Rao")).toBeNull();
  });

  it("switches from one saved consignee to another", () => {
    expect(matchSavedRecipient([ANITHA, KIRAN], recipientFrom(ANITHA), "name", "Kiran Shah")).toBe(KIRAN);
  });
});

describe("RecipientFields autofill", () => {
  function Harness({ onPickSaved }: { onPickSaved: (r: SavedRecipientDto) => void }) {
    const [value, setValue] = useState<RecipientForm>(emptyRecipient);
    return (
      <RecipientFields
        value={value}
        onChange={setValue}
        errors={{}}
        isIndia={false}
        country="United States"
        saved={[ANITHA, KIRAN]}
        onPickSaved={(r) => {
          onPickSaved(r);
          setValue(recipientFrom(r));
        }}
      />
    );
  }

  it("fills the consignee once their saved name is typed", async () => {
    const onPickSaved = vi.fn();
    render(<Harness onPickSaved={onPickSaved} />);
    await userEvent.type(screen.getByLabelText("Recipient name"), "Anitha Rao");
    expect(onPickSaved).toHaveBeenCalledWith(ANITHA);
    expect(screen.getByLabelText("Recipient phone")).toHaveValue("+1 214 555 0142");
    expect(screen.getByLabelText("Address line 1")).toHaveValue("4521 Cedar Springs Rd");
  });

  it("offers the saved names as suggestions", () => {
    render(<Harness onPickSaved={vi.fn()} />);
    const list = screen.getByLabelText("Recipient name").getAttribute("list");
    const options = [...document.querySelectorAll(`datalist[id="${list}"] option`)].map((o) => o.getAttribute("value"));
    expect(options).toEqual(["Anitha Rao", "Kiran Shah"]);
  });
});

describe("alternate phone", () => {
  const filled: RecipientForm = {
    ...emptyRecipient,
    name: "Ravi Kumar",
    phone: "+1 416 555 0134",
    addressLine1: "88 Bloor St",
    city: "Toronto",
    state: "Ontario",
    postalCode: "M4W 3L4",
  };

  it("is optional, checked when given, and sent only when typed", () => {
    expect(validateRecipient(filled).alternatePhone).toBeUndefined();
    expect(toRecipientPayload(filled).alternatePhone).toBeUndefined();
    expect(validateRecipient({ ...filled, alternatePhone: "call after 6" }).alternatePhone).toBeTruthy();
    expect(toRecipientPayload({ ...filled, alternatePhone: " +1 416 555 0199 " }).alternatePhone).toBe("+1 416 555 0199");
  });

  it("is filled back from a saved consignee", () => {
    expect(recipientFrom({ ...filled, alternatePhone: "+1 416 555 0199" }).alternatePhone).toBe("+1 416 555 0199");
  });
});
