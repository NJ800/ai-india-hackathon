"use client";

import { ALLERGENS, CITIES, DIETS } from "@/lib/vocab";

export interface ProfileDraft {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

const DIET_LABEL: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export const allergenLabel = (a: string) => a.replace("_", " ");

/** Diet, allergens, city and budget inputs, shared by signup and the profile editor. */
export function ProfileFields({
  value,
  onChange,
}: {
  value: ProfileDraft;
  onChange: (v: ProfileDraft) => void;
}) {
  const field = "mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm";
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Diet
        <select
          className={field}
          value={value.diet}
          onChange={(e) => onChange({ ...value, diet: e.target.value })}
        >
          {DIETS.map((d) => (
            <option key={d} value={d}>
              {DIET_LABEL[d]}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend className="text-sm font-medium">Allergens</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = value.allergens.includes(a);
            return (
              <label
                key={a}
                className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${on ? "border-orange-500 bg-orange-50 text-orange-800" : "border-neutral-300"}`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() =>
                    onChange({
                      ...value,
                      allergens: on
                        ? value.allergens.filter((x) => x !== a)
                        : [...value.allergens, a],
                    })
                  }
                />
                {allergenLabel(a)}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">
          City
          <select
            className={field}
            value={value.city}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
          >
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Budget per order (₹)
          <input
            className={field}
            type="number"
            min={1}
            step={1}
            value={value.budget}
            onChange={(e) => onChange({ ...value, budget: Number(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}
