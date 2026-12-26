"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ALLERGENS, CITIES, DIETS } from "@/domain/types";
import { api } from "@/lib/client/api";

interface ProfileData {
  diet: string;
  allergens: string[];
  city: string;
  address_line: string | null;
  default_budget: number | null;
}

const DIET_LABELS: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };
const ALLERGEN_LABELS: Record<string, string> = { dairy: "Dairy", gluten: "Gluten", soy: "Soy", peanut: "Peanut", tree_nut: "Tree nuts", egg: "Egg", shellfish: "Shellfish" };

export function ProfileForm({ onSaved, submitLabel }: { onSaved: () => void; submitLabel: string }) {
  const [profile, setProfile] = useState<ProfileData>({ diet: "veg", allergens: [], city: "Bengaluru", address_line: "", default_budget: 500 });
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ profile: ProfileData | null }>("/api/profile")
      .then((result) => result.profile && setProfile(result.profile))
      .catch(() => undefined);
  }, []);

  function toggleAllergen(allergen: string) {
    setProfile((current) => ({
      ...current,
      allergens: current.allergens.includes(allergen) ? current.allergens.filter((item) => item !== allergen) : [...current.allergens, allergen],
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      await api("/api/profile", {
        method: "PUT",
        body: JSON.stringify({ ...profile, address_line: profile.address_line?.trim() ? profile.address_line.trim() : null }),
      });
      setStatus("Saved.");
      onSaved();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <fieldset>
        <legend>Diet</legend>
        <div className="choices">
          {DIETS.map((diet) => (
            <label key={diet}>
              <input type="radio" name="diet" value={diet} checked={profile.diet === diet} onChange={() => setProfile({ ...profile, diet })} />
              {DIET_LABELS[diet]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        <div className="choices">
          {ALLERGENS.map((allergen) => (
            <label key={allergen}>
              <input type="checkbox" checked={profile.allergens.includes(allergen)} onChange={() => toggleAllergen(allergen)} />
              {ALLERGEN_LABELS[allergen]}
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        City
        <select value={profile.city} onChange={(event) => setProfile({ ...profile, city: event.target.value })}>
          {CITIES.map((city) => (
            <option key={city} value={city}>
              {city}
            </option>
          ))}
        </select>
      </label>
      <label>
        Delivery address
        <input value={profile.address_line ?? ""} onChange={(event) => setProfile({ ...profile, address_line: event.target.value })} placeholder="Flat, street, area" maxLength={200} />
      </label>
      <label>
        Usual budget (₹)
        <input
          type="number"
          min={1}
          max={100000}
          value={profile.default_budget ?? ""}
          onChange={(event) => setProfile({ ...profile, default_budget: event.target.value ? Number(event.target.value) : null })}
        />
      </label>
      <button type="submit" className="primary" disabled={saving}>
        {saving ? "Saving…" : submitLabel}
      </button>
      {status ? <p role="status">{status}</p> : null}
    </form>
  );
}
