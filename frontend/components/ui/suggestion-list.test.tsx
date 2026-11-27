import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SuggestionList } from "./suggestion-list";

type Person = { name: string; pin: string; city: string };
const PEOPLE: Person[] = [
  { name: "Urumadla Lavanya", pin: "86001", city: "Flagstaff" },
  { name: "Umashankar Meda", pin: "94551", city: "Livermore" },
  { name: "Kiran Shah", pin: "NW1 6XE", city: "London" },
];

function Harness({ onPick }: { onPick: (p: Person) => void }) {
  const [value, setValue] = useState("");
  return (
    <>
      <label htmlFor="consignee">Company name</label>
      <input id="consignee" value={value} onChange={(e) => setValue(e.target.value)} />
      <SuggestionList<Person>
        inputId="consignee"
        query={value}
        minChars={1}
        search={(q) => PEOPLE.filter((p) => p.name.toLowerCase().startsWith(q.toLowerCase()))}
        cells={(p) => [p.name, p.pin, p.city]}
        onPick={(p) => {
          onPick(p);
          setValue(p.name);
        }}
      />
    </>
  );
}

describe("SuggestionList", () => {
  it("lists matches one per line, and arrow keys with Enter pick one", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);

    await userEvent.type(screen.getByLabelText("Company name"), "u");
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "Urumadla Lavanya | 86001 | Flagstaff",
      "Umashankar Meda | 94551 | Livermore",
    ]);

    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith(PEOPLE[1]);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Company name")).toHaveValue("Umashankar Meda");
  });

  it("picks with a click", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await userEvent.type(screen.getByLabelText("Company name"), "ki");
    await userEvent.click(await screen.findByRole("option", { name: /Kiran Shah/ }));
    expect(onPick).toHaveBeenCalledWith(PEOPLE[2]);
  });
});
