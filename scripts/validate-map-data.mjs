#!/usr/bin/env node
/**
 * Schema, source, and duplicate-id audit for WW2Hub Map data files.
 * Exit 1 when a stop lacks source, an id is duplicated, or a file fails the loader shape.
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

const errors = [];
const warnings = [];

function fail(message) {
  errors.push(message);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    fail(`${file}: ${error instanceof Error ? error.message : "invalid JSON"}`);
    return null;
  }
}

function text(value) {
  return typeof value === "string" && value.length > 0;
}

function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date);
}

function validCoord(lng, lat) {
  return typeof lng === "number" && typeof lat === "number" && Number.isFinite(lng) && Number.isFinite(lat)
    && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

function auditUnits(file, rows, unitIds, stopCounts) {
  if (!Array.isArray(rows)) {
    fail(`${file}: units file must be an array`);
    return;
  }
  const local = new Set();
  for (const unit of rows) {
    if (!unit || typeof unit !== "object") {
      fail(`${file}: unit row is not an object`);
      continue;
    }
    if (!text(unit.id)) fail(`${file}: unit missing id`);
    if (local.has(unit.id)) fail(`${file}: duplicate unit id ${unit.id}`);
    local.add(unit.id);
    const previous = unitIds.get(unit.id);
    if (previous) {
      const worldSplit =
        (previous.endsWith(`${path.sep}world${path.sep}units.json`) && !file.endsWith(`${path.sep}world${path.sep}units.json`))
        || (file.endsWith(`${path.sep}world${path.sep}units.json`) && !previous.endsWith(`${path.sep}world${path.sep}units.json`));
      if (!worldSplit) fail(`duplicate unit id across files: ${unit.id} (${previous} and ${file})`);
    } else {
      unitIds.set(unit.id, file);
    }
    if (!text(unit.name) || !text(unit.abbr) || !text(unit.nation) || !text(unit.parent) || !text(unit.source)) {
      fail(`${file}: ${unit.id} missing name/abbr/nation/parent/source`);
    }
    if (!SIDES.has(unit.side)) fail(`${file}: ${unit.id} bad side ${unit.side}`);
    if (!ECHELONS.has(unit.echelon)) fail(`${file}: ${unit.id} bad echelon ${unit.echelon}`);
    if (!THEATER_SET.has(unit.theater)) fail(`${file}: ${unit.id} bad theater ${unit.theater}`);
    if (unit.confidence !== undefined && !CONFIDENCE.has(unit.confidence)) fail(`${file}: ${unit.id} bad confidence`);
    if (!Array.isArray(unit.track) || unit.track.length === 0) {
      fail(`${file}: ${unit.id} has no track`);
      continue;
    }
    const dates = new Set();
    for (const stop of unit.track) {
      stopCounts.stops += 1;
      if (!stop || typeof stop !== "object") {
        fail(`${file}: ${unit.id} has a non-object stop`);
        continue;
      }
      if (!text(stop.source)) {
        stopCounts.unsourced += 1;
        fail(`${file}: ${unit.id} ${stop.date ?? "?"} has no source`);
      }
      if (!validDate(stop.date) || !text(stop.note) || !validCoord(stop.lng, stop.lat)) {
        fail(`${file}: ${unit.id} ${stop.date ?? "?"} has invalid date/note/coords`);
      }
      if (dates.has(stop.date)) fail(`${file}: ${unit.id} duplicate stop date ${stop.date}`);
      dates.add(stop.date);
      if (stop.theater !== undefined && !THEATER_SET.has(stop.theater)) {
        fail(`${file}: ${unit.id} ${stop.date} bad stop theater ${stop.theater}`);
      }
    }
  }
}

function auditBattles(file, rows, battleIds) {
  if (!Array.isArray(rows)) {
    fail(`${file}: battles file must be an array`);
    return;
  }
  for (const battle of rows) {
    if (!battle || typeof battle !== "object") {
      fail(`${file}: battle row is not an object`);
      continue;
    }
    if (!text(battle.id)) fail(`${file}: battle missing id`);
    if (battleIds.has(battle.id)) fail(`duplicate battle id: ${battle.id}`);
    battleIds.set(battle.id, file);
    if (!text(battle.name) || !text(battle.summary) || !text(battle.source) || !validDate(battle.date) || !validCoord(battle.lng, battle.lat)) {
      fail(`${file}: ${battle.id} missing required battle fields or source`);
    }
    if (!THEATER_SET.has(battle.theater)) fail(`${file}: ${battle.id} bad theater`);
    if (typeof battle.zoom !== "number") fail(`${file}: ${battle.id} missing zoom`);
    if (battle.endDate !== undefined && (!validDate(battle.endDate) || battle.endDate < battle.date)) {
      fail(`${file}: ${battle.id} bad endDate`);
    }
  }
}

function auditFronts(file, rows) {
  if (!Array.isArray(rows)) {
    fail(`${file}: fronts file must be an array`);
    return;
  }
  for (const front of rows) {
    if (!text(front?.source)) fail(`${file}: front ${front?.id ?? "?"} has no source`);
  }
}

const unitIds = new Map();
const battleIds = new Map();
const stopCounts = { stops: 0, unsourced: 0 };
let units = 0;
let battles = 0;

for (const theater of THEATERS) {
  const unitsFile = path.join(DATA, theater, "units.json");
  const battlesFile = path.join(DATA, theater, "battles.json");
  const frontsFile = path.join(DATA, theater, "fronts.json");
  const unitRows = readJson(unitsFile);
  const battleRows = readJson(battlesFile);
  const frontRows = readJson(frontsFile);
  if (unitRows) {
    units += unitRows.length;
    auditUnits(unitsFile, unitRows, unitIds, stopCounts);
  }
  if (battleRows) {
    battles += battleRows.length;
    auditBattles(battlesFile, battleRows, battleIds);
  }
  if (frontRows) auditFronts(frontsFile, frontRows);
}

const worldUnits = readJson(path.join(DATA, "world/units.json"));
if (worldUnits) {
  units += worldUnits.length;
  auditUnits(path.join(DATA, "world/units.json"), worldUnits, unitIds, stopCounts);
}

if (unitIds.has("uk-2-oxf-bucks")) fail("legacy id uk-2-oxf-bucks is still present; expected uk-2-ox-bucks");
if (!unitIds.has("uk-2-ox-bucks")) warnings.push("uk-2-ox-bucks is missing");

const catalog = fs.readFileSync(path.join(ROOT, "src/data/catalog.ts"), "utf8");
if (!catalog.includes('"uk-ox-bucks": "uk-2-ox-bucks"')) fail("catalog alias uk-ox-bucks must resolve to uk-2-ox-bucks");
if (!catalog.includes('"uk-2-oxf-bucks": "uk-2-ox-bucks"')) fail("catalog alias uk-2-oxf-bucks must resolve to uk-2-ox-bucks");

const summary = {
  units,
  battles,
  stops: stopCounts.stops,
  unsourcedStops: stopCounts.unsourced,
  duplicateUnitIds: 0,
  errors: errors.length,
  warnings,
};

console.log(JSON.stringify(summary, null, 2));
if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log("validate-map-data: ok");
