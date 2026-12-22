"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ALLERGENS, CITIES, DIETS } from "@/lib/vocab";
import { allergenLabel, DIET_LABEL } from "./app/format";

export { allergenLabel };

export interface ProfileDraft {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

/**
 * Native <select> styled like the Input: keyboard, screen reader and mobile
 * pickers work as the platform expects.
 */
export const selectClass =
  "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** Diet, allergens, city and budget inputs, shared by signup and the profile editor. */
export function ProfileFields({
  value,
  onChange,
  idPrefix = "pf",
}: {
  value: ProfileDraft;
  onChange: (v: ProfileDraft) => void;
  idPrefix?: string;
}) {
  const id = (s: string) => `${idPrefix}-${s}`;
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={id("diet")}>Diet</Label>
        <select
          id={id("diet")}
          className={selectClass}
          value={value.diet}
          onChange={(e) => onChange({ ...value, diet: e.target.value })}
        >
          {DIETS.map((d) => (
            <option key={d} value={d}>
              {DIET_LABEL[d]}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Allergens to avoid</legend>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
          {ALLERGENS.map((a) => {
            const on = value.allergens.includes(a);
            return (
              <div key={a} className="flex items-center gap-2">
                <Checkbox
                  id={id(`allergen-${a}`)}
                  checked={on}
                  onCheckedChange={(c) =>
                    onChange({
                      ...value,
                      allergens: c
                        ? [...value.allergens.filter((x) => x !== a), a]
                        : value.allergens.filter((x) => x !== a),
                    })
                  }
                />
                <Label htmlFor={id(`allergen-${a}`)} className="font-normal capitalize">
                  {allergenLabel(a)}
                </Label>
              </div>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={id("city")}>City</Label>
          <select
            id={id("city")}
            className={selectClass}
            value={value.city}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
          >
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id("budget")}>Budget per order (₹)</Label>
          <Input
            id={id("budget")}
            className="num h-9 bg-card"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={value.budget}
            onChange={(e) => onChange({ ...value, budget: Number(e.target.value) })}
          />
        </div>
      </div>
    </div>
  );
}
