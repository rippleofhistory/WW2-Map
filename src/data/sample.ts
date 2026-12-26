import type { Battle, FrontLine, PlaceLabel, Unit } from "../types.ts";

/**
 * Beach labels only. Unit, front, and battle coordinates load from
 * public/data/normandy/*.json. Do not put a second coordinate table here.
 */
export const PLACEHOLDER_SOURCE = "Published Normandy beach and town names.";

export const UNITS: readonly Unit[] = [];
export const FRONTS: readonly FrontLine[] = [];
export const BATTLES: readonly Battle[] = [];

export const LABELS: readonly PlaceLabel[] = [
  { id: "utah", name: "Utah", theater: "normandy", lng: -1.22, lat: 49.43, source: "Published Utah Beach landing area." },
  { id: "omaha", name: "Omaha", theater: "normandy", lng: -0.9, lat: 49.39, source: "Published Omaha Beach landing area." },
  { id: "gold", name: "Gold", theater: "normandy", lng: -0.58, lat: 49.37, source: "Published Gold Beach landing area." },
  { id: "juno", name: "Juno", theater: "normandy", lng: -0.46, lat: 49.36, source: "Published Juno Beach landing area." },
  { id: "sword", name: "Sword", theater: "normandy", lng: -0.28, lat: 49.34, source: "Published Sword Beach landing area." },
  { id: "carentan-label", name: "Carentan", theater: "normandy", lng: -1.246, lat: 49.304, source: "Published commune location, Carentan." },
  { id: "bayeux", name: "Bayeux", theater: "normandy", lng: -0.704, lat: 49.276, source: "Published commune location, Bayeux." },
  { id: "caen", name: "Caen", theater: "normandy", lng: -0.37, lat: 49.181, source: "Published commune location, Caen." },
  { id: "villers-label", name: "Villers-Bocage", theater: "normandy", lng: -0.655, lat: 49.078, source: "Published commune location, Villers-Bocage." },
];

export const NATIONS: readonly string[] = [];

export function unitById(_id: string | null): Unit | null {
  return null;
}

export function battleById(_id: string | null): Battle | null {
  return null;
}
