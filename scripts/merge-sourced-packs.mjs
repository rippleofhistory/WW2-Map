#!/usr/bin/env node
/**
 * Merge sourced research packs into public/data.
 * No source, no pin. Same calendar date keeps the existing repo row.
 * Does not interpolate missing dates.
 *
 * Usage:
 *   node scripts/merge-sourced-packs.mjs /path/to/ww2-map-movements
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "public/data");
const THEATERS = ["normandy", "nw-europe", "italy", "eastern-front", "burma", "pacific", "north-africa"];
const SIDES = new Set(["allied", "axis", "soviet", "japanese"]);
const ECHELONS = new Set(["army-group", "army", "corps", "division", "brigade", "regiment", "battalion", "company"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);
const THEATER_SET = new Set(THEATERS);

const EXTRA_ALIASES = {
  "uk-sherwood-rangers": "sherwood-rangers-yeomanry",
  "pl-3rd-carpathian-div": "pl-3-carpathian",
  "rn-hms-illustrious": "hms-illustrious",
  "rn-hms-illustrious-faa": "faa-illustrious",
  "pl-westerplatte-garrison": "pl-westerplatte",
  "uk-2-oxf-bucks": "uk-2-ox-bucks",
  "uk-ox-bucks": "uk-2-ox-bucks",
  "km-admiral-graf-spee": "kms-graf-spee",
  "km-scharnhorst-kg": "kms-scharnhorst",
  "rn-force-g-river-plate": "rn-force-g",
  "de-15-panzer": "de-15th-panzer",
  "de-90th-light": "de-90-light",
  "de-2-ss": "de-2-ss-panzer",
  "uk-no3-commando": "uk-3-commando",
  "us-sixth-army-luzon": "us-6th-army",
  "ijn-yamato-ten-go": "ijn-yamato",
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function text(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function loadCatalogAliases() {
  const source = fs.readFileSync(path.join(ROOT, "src/data/catalog.ts"), "utf8");
  const aliases = { ...EXTRA_ALIASES };
  const block = source.match(/export const UNIT_ALIASES: Record<string, string> = \{([\s\S]*?)\n\};/);
  if (!block) return aliases;
  for (const match of block[1].matchAll(/"([^"]+)":\s*"([^"]+)"/g)) {
    aliases[match[1]] = match[2];
  }
  aliases["uk-2-oxf-bucks"] = "uk-2-ox-bucks";
  aliases["uk-ox-bucks"] = "uk-2-ox-bucks";
  return aliases;
}

function canonicalId(id, aliases) {
  let current = id;
  const seen = new Set();
  while (aliases[current] && !seen.has(current)) {
    seen.add(current);
    current = aliases[current];
  }
  return current;
}

function validCoord(lng, lat) {
  return typeof lng === "number" && typeof lat === "number" && Number.isFinite(lng) && Number.isFinite(lat)
    && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "1939-09-01" && date <= "1945-09-02";
}

function cleanStop(point, stats) {
  if (!point || typeof point !== "object") {
    stats.skippedStops += 1;
    return null;
  }
  const source = text(point.source);
  if (!source) {
    stats.unsourcedDropped += 1;
    return null;
  }
  const date = text(point.date);
  const note = text(point.note);
  if (!date || !validDate(date) || !note || !validCoord(point.lng, point.lat)) {
    stats.skippedStops += 1;
    return null;
  }
  const stop = {
    date,
    lng: point.lng,
    lat: point.lat,
    note,
    source,
  };
  const place = text(point.place);
  if (place) stop.place = place;
  if (CONFIDENCE.has(point.confidence)) stop.confidence = point.confidence;
  if (THEATER_SET.has(point.theater)) stop.theater = point.theater;
  return stop;
}

function cleanUnit(raw, aliases, existingById, stats) {
  if (!raw || typeof raw !== "object") return null;
  const incomingId = text(raw.id);
  if (!incomingId) return null;
  const id = canonicalId(incomingId, aliases);
  if (id !== incomingId) stats.idsRemapped.push({ from: incomingId, to: id });
  const existing = existingById.get(id) ?? existingById.get(incomingId) ?? null;
  const name = text(raw.name) ?? existing?.name ?? null;
  const abbr = text(raw.abbr) ?? existing?.abbr ?? null;
  const nation = text(raw.nation) ?? existing?.nation ?? null;
  const side = SIDES.has(raw.side) ? raw.side : existing?.side ?? null;
  const echelon = ECHELONS.has(raw.echelon) ? raw.echelon : existing?.echelon ?? null;
  const parent = text(raw.parent) ?? existing?.parent ?? "Parent formation not stated in the sourced pack";
  const theater = THEATER_SET.has(raw.theater) ? raw.theater : existing?.theater ?? (THEATER_SET.has(raw.track?.[0]?.theater) ? raw.track[0].theater : null);
  const source = text(raw.source) ?? existing?.source ?? null;
  if (!name || !abbr || !nation || !side || !echelon || !theater || !source) {
    stats.skippedUnits.push({ id: incomingId, reason: "missing required unit fields" });
    return null;
  }
  const track = [];
  const seenDates = new Set();
  for (const point of Array.isArray(raw.track) ? raw.track : []) {
    const stop = cleanStop(point, stats);
    if (!stop) continue;
    if (seenDates.has(stop.date)) {
      stats.duplicateDatesDropped += 1;
      continue;
    }
    seenDates.add(stop.date);
    track.push(stop);
  }
  if (track.length === 0) {
    stats.skippedUnits.push({ id, reason: "no sourced stops" });
    return null;
  }
  track.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const unit = {
    id,
    name: existing?.name ?? name,
    abbr: existing?.abbr ?? abbr,
    nation: existing?.nation ?? nation,
    side: existing?.side ?? side,
    echelon: existing?.echelon ?? echelon,
    parent: existing?.parent && existing.parent !== "Not in this sample" ? existing.parent : parent,
    theater: existing?.theater ?? theater,
    source: existing?.source ?? source,
    track,
  };
  const confidence = CONFIDENCE.has(raw.confidence) ? raw.confidence : existing?.confidence;
  if (confidence) unit.confidence = confidence;
  if (raw.featured === true || existing?.featured === true) unit.featured = true;
  if (typeof existing?.strength === "number") unit.strength = existing.strength;
  return unit;
}

function mergeTrack(existing, incoming, stats) {
  const byDate = new Map(existing.track.map((point) => [point.date, point]));
  let added = 0;
  for (const point of incoming.track) {
    if (byDate.has(point.date)) {
      stats.sameDateKept += 1;
      continue;
    }
    byDate.set(point.date, point);
    added += 1;
  }
  const track = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { unit: { ...existing, track }, added };
}

function collectPackUnits(packDir) {
  const units = [];
  const europe = readJson(path.join(packDir, "europe-africa/units-researched.json"));
  for (const [theater, rows] of Object.entries(europe.theaters ?? {})) {
    for (const unit of rows) units.push({ unit, origin: `europe-africa:${theater}` });
  }
  for (const unit of readJson(path.join(packDir, "eastern-front/units-researched.json"))) {
    units.push({ unit, origin: "eastern-front" });
  }
  for (const unit of readJson(path.join(packDir, "pacific-burma/units-researched.json"))) {
    units.push({ unit, origin: "pacific-burma" });
  }
  const files = fs.readdirSync(packDir).filter((name) => name.endsWith(".json") && name.startsWith("general-"));
  for (const file of files.sort()) {
    const data = readJson(path.join(packDir, file));
    if (Array.isArray(data)) units.push(...data.map((unit) => ({ unit, origin: file })));
  }
  return units;
}

function collectPackBattles(packDir) {
  const battles = [];
  const europe = readJson(path.join(packDir, "europe-africa/battles-researched.json"));
  for (const rows of Object.values(europe.theaters ?? {})) battles.push(...rows);
  battles.push(...readJson(path.join(packDir, "eastern-front/battles-researched.json")));
  battles.push(...readJson(path.join(packDir, "pacific-burma/battles-researched.json")));
  return battles;
}

function cleanBattle(raw, aliases, stats) {
  const id = text(raw.id);
  const name = text(raw.name);
  const theater = THEATER_SET.has(raw.theater) ? raw.theater : null;
  const date = text(raw.date);
  const summary = text(raw.summary);
  const source = text(raw.source);
  const zoom = typeof raw.zoom === "number" && Number.isFinite(raw.zoom) ? raw.zoom : null;
  if (!id || !name || !theater || !date || !validDate(date) || !summary || !source || zoom === null || !validCoord(raw.lng, raw.lat)) {
    stats.skippedBattles.push({ id: raw.id ?? null, reason: "missing required battle fields or source" });
    return null;
  }
  const battle = {
    id,
    name,
    theater,
    date,
    lng: raw.lng,
    lat: raw.lat,
    zoom,
    summary,
    source,
  };
  if (CONFIDENCE.has(raw.confidence)) battle.confidence = raw.confidence;
  const endDate = text(raw.endDate);
  if (endDate && validDate(endDate) && endDate >= date) battle.endDate = endDate;
  const unitIds = Array.isArray(raw.units) ? raw.units : Array.isArray(raw.unitIds) ? raw.unitIds : [];
  if (unitIds.length > 0) {
    battle.units = [...new Set(unitIds.map((item) => canonicalId(String(item), aliases)).filter(Boolean))];
  }
  return battle;
}

function loadRepoUnits() {
  const files = [];
  for (const theater of THEATERS) {
    files.push({ file: path.join(DATA, theater, "units.json"), theater, kind: "theater" });
  }
  files.push({ file: path.join(DATA, "world/units.json"), theater: "world", kind: "world" });
  const byId = new Map();
  const lists = new Map();
  for (const entry of files) {
    const rows = readJson(entry.file);
    lists.set(entry.file, rows);
    for (const unit of rows) {
      byId.set(unit.id, { unit, file: entry.file });
    }
  }
  return { byId, lists, files };
}

function destinationFile(unit, existingFile) {
  if (existingFile) return existingFile;
  if (unit.theater === "normandy") return path.join(DATA, "normandy/units.json");
  if (THEATER_SET.has(unit.theater)) return path.join(DATA, unit.theater, "units.json");
  return path.join(DATA, "world/units.json");
}

function renameOxfBucks(repo) {
  const current = repo.byId.get("uk-2-oxf-bucks");
  if (!current) return false;
  current.unit.id = "uk-2-ox-bucks";
  repo.byId.delete("uk-2-oxf-bucks");
  repo.byId.set("uk-2-ox-bucks", current);
  const battlesFile = path.join(DATA, "normandy/battles.json");
  const battles = readJson(battlesFile);
  let changed = false;
  for (const battle of battles) {
    if (!Array.isArray(battle.units)) continue;
    battle.units = battle.units.map((id) => {
      if (id === "uk-2-oxf-bucks") {
        changed = true;
        return "uk-2-ox-bucks";
      }
      return id;
    });
  }
  if (changed) writeJson(battlesFile, battles);
  return true;
}

function main() {
  const packDir = path.resolve(process.argv[2] ?? "/tmp/ww2-packs/ww2-map-movements");
  if (!fs.existsSync(packDir)) {
    console.error(`Pack directory not found: ${packDir}`);
    process.exit(1);
  }
  const aliases = loadCatalogAliases();
  const stats = {
    unsourcedDropped: 0,
    skippedStops: 0,
    duplicateDatesDropped: 0,
    sameDateKept: 0,
    unitsAdded: 0,
    unitsUpdated: 0,
    stopsAdded: 0,
    battlesAdded: 0,
    battlesSkippedExisting: 0,
    skippedUnits: [],
    skippedBattles: [],
    idsRemapped: [],
    renamed: [],
    overlapsMerged: [],
  };

  const repo = loadRepoUnits();
  if (renameOxfBucks(repo)) stats.renamed.push({ from: "uk-2-oxf-bucks", to: "uk-2-ox-bucks" });

  const existingById = new Map([...repo.byId.entries()].map(([id, row]) => [id, row.unit]));
  const incoming = collectPackUnits(packDir);
  const mergedIncoming = new Map();

  for (const { unit } of incoming) {
    const cleaned = cleanUnit(unit, aliases, existingById, stats);
    if (!cleaned) continue;
    const previous = mergedIncoming.get(cleaned.id);
    if (!previous) {
      mergedIncoming.set(cleaned.id, cleaned);
      continue;
    }
    stats.overlapsMerged.push(cleaned.id);
    const { unit: merged } = mergeTrack(previous, cleaned, stats);
    mergedIncoming.set(cleaned.id, merged);
  }

  for (const incomingUnit of mergedIncoming.values()) {
    const existing = repo.byId.get(incomingUnit.id);
    if (!existing) {
      const file = destinationFile(incomingUnit, null);
      const list = repo.lists.get(file);
      list.push(incomingUnit);
      repo.byId.set(incomingUnit.id, { unit: incomingUnit, file });
      stats.unitsAdded += 1;
      stats.stopsAdded += incomingUnit.track.length;
      continue;
    }
    const { unit, added } = mergeTrack(existing.unit, incomingUnit, stats);
    if (added > 0) {
      existing.unit.track = unit.track;
      const list = repo.lists.get(existing.file);
      const index = list.findIndex((row) => row.id === existing.unit.id);
      if (index >= 0) list[index] = existing.unit;
      stats.unitsUpdated += 1;
      stats.stopsAdded += added;
    }
  }

  for (const [file, rows] of repo.lists) writeJson(file, rows);

  const battleFiles = new Map();
  const existingBattleIds = new Set();
  for (const theater of THEATERS) {
    const file = path.join(DATA, theater, "battles.json");
    const rows = readJson(file);
    battleFiles.set(theater, { file, rows });
    for (const battle of rows) existingBattleIds.add(battle.id);
  }

  for (const raw of collectPackBattles(packDir)) {
    const battle = cleanBattle(raw, aliases, stats);
    if (!battle) continue;
    if (existingBattleIds.has(battle.id)) {
      stats.battlesSkippedExisting += 1;
      const bucket = battleFiles.get(battle.theater);
      const current = bucket?.rows.find((row) => row.id === battle.id);
      if (current && battle.endDate && !current.endDate) current.endDate = battle.endDate;
      continue;
    }
    const bucket = battleFiles.get(battle.theater);
    bucket.rows.push(battle);
    existingBattleIds.add(battle.id);
    stats.battlesAdded += 1;
  }
  for (const { file, rows } of battleFiles.values()) writeJson(file, rows);

  const uniqueRemaps = [];
  const seenRemap = new Set();
  for (const row of stats.idsRemapped) {
    const key = `${row.from}->${row.to}`;
    if (seenRemap.has(key)) continue;
    seenRemap.add(key);
    uniqueRemaps.push(row);
  }
  stats.idsRemapped = uniqueRemaps;
  stats.overlapsMerged = [...new Set(stats.overlapsMerged)];

  const reportPath = path.join(ROOT, "scripts/merge-report.json");
  writeJson(reportPath, stats);
  console.log(JSON.stringify({
    unitsAdded: stats.unitsAdded,
    unitsUpdated: stats.unitsUpdated,
    stopsAdded: stats.stopsAdded,
    battlesAdded: stats.battlesAdded,
    unsourcedDropped: stats.unsourcedDropped,
    idsRemapped: stats.idsRemapped.length,
    overlapsMerged: stats.overlapsMerged,
    renamed: stats.renamed,
  }, null, 2));
}

main();
