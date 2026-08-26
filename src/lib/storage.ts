import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openDB } from "idb";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Database, Ingredient, Recipe, RecipeSection } from "../types";
import { createDefaultDatabase, createId, flattenSections } from "../data/defaultData";
import { normalizeThemePreference } from "./theme";

export const runningInTauri = (): boolean => "__TAURI_INTERNALS__" in window;
const browserKey = "heidin-reseptivihko-database";
const indexedDbName = "heidin-reseptivihko";
const indexedDbStore = "database";

async function browserDatabase() {
  return openDB(indexedDbName, 1, { upgrade(db) { if (!db.objectStoreNames.contains(indexedDbStore)) db.createObjectStore(indexedDbStore); } });
}

export async function loadDatabase(): Promise<Database> {
  try {
    if (runningInTauri()) {
      const data = await invoke<Database | null>("load_database");
      return data ? migrateDatabase(data) : createDefaultDatabase();
    }
    const db = await browserDatabase();
    const stored = await db.get(indexedDbStore, "main") as Database | undefined;
    if (stored) return migrateDatabase(stored);
    // One-time transition from the version 1 browser preview. Recipe data is no longer kept in LocalStorage.
    const legacy = localStorage.getItem(browserKey);
    if (legacy) {
      const migrated = migrateDatabase(JSON.parse(legacy) as Database);
      await db.put(indexedDbStore, migrated, "main");
      localStorage.removeItem(browserKey);
      return migrated;
    }
    return createDefaultDatabase();
  } catch (error) {
    console.error("Tietokannan lataus epäonnistui", error);
    throw new Error("Reseptivihkon tietoja ei voitu avata.");
  }
}

export async function saveDatabase(database: Database): Promise<void> {
  if (runningInTauri()) {
    await invoke("save_database", { database });
    return;
  }
  const db = await browserDatabase();
  await db.put(indexedDbStore, database, "main");
}

export async function selectDocxFiles(): Promise<string[]> {
  if (!runningInTauri()) return [];
  const result = await open({
    multiple: true,
    filters: [{ name: "Word-tiedostot", extensions: ["docx"] }],
    title: "Valitse tuotavat Word-reseptit",
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function readBinaryFile(path: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<number[]>("read_binary_file", { path }));
}

export async function createBackup(database: Database): Promise<string | null> {
  if (!runningInTauri()) { const name = `Heidin-Reseptivihko-varmuuskopio-${new Date().toISOString().slice(0, 10)}.arkisto`; const bytes = zipSync({ "manifest.json": strToU8(JSON.stringify({ format: "heidin-reseptivihko-arkisto", version: 2, createdAt: new Date().toISOString() })), "database.json": strToU8(JSON.stringify(database)) }); downloadBlob(new Blob([bytes.slice().buffer], { type: "application/zip" }), name); return name; }
  const destination = await save({
    title: "Tallenna varmuuskopio",
    defaultPath: `Heidin-Reseptivihko-varmuuskopio-${new Date().toISOString().slice(0, 10)}.arkisto`,
    filters: [{ name: "Heidin Reseptivihkon varmuuskopio", extensions: ["arkisto"] }],
  });
  if (!destination) return null;
  await invoke("export_backup", { destination, database });
  return destination;
}

export async function restoreBackup(): Promise<Database | null> {
  if (!runningInTauri()) { const file = await chooseBrowserFile([".arkisto", ".json"]); if (!file) return null; if (file.name.toLocaleLowerCase().endsWith(".json")) return migrateDatabase(JSON.parse(await file.text()) as Database); const archive = unzipSync(new Uint8Array(await file.arrayBuffer())); if (!archive["database.json"]) throw new Error("Varmuuskopiosta puuttuu reseptitietokanta."); return migrateDatabase(JSON.parse(strFromU8(archive["database.json"])) as Database); }
  const source = await open({
    multiple: false,
    title: "Valitse palautettava varmuuskopio",
    filters: [{ name: "Heidin Reseptivihkon varmuuskopio", extensions: ["arkisto", "zip"] }],
  });
  if (!source || Array.isArray(source)) return null;
  const data = await invoke<Database>("restore_backup", { source });
  return migrateDatabase(data);
}

export async function exportReadableJson(database: Database): Promise<string | null> {
  if (!runningInTauri()) { const name = `Heidin-reseptit-${new Date().toISOString().slice(0, 10)}.json`; downloadBlob(new Blob([JSON.stringify(database, null, 2)], { type: "application/json" }), name); return name; }
  const destination = await save({
    title: "Vie reseptit JSON-tiedostoksi",
    defaultPath: `Heidin-reseptit-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "JSON-tiedosto", extensions: ["json"] }],
  });
  if (!destination) return null;
  await invoke("export_json", { destination, database });
  return destination;
}

export async function saveDocumentBytes(bytes: Uint8Array, defaultName: string): Promise<string | null> {
  if (!runningInTauri()) {
    const blob = new Blob([bytes.slice().buffer], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = defaultName; link.click(); URL.revokeObjectURL(url); return defaultName;
  }
  const destination = await save({ title: "Tallenna Word-resepti", defaultPath: defaultName, filters: [{ name: "Word-tiedosto", extensions: ["docx"] }] });
  if (!destination) return null;
  await invoke("save_binary_file", { destination, bytes: Array.from(bytes) });
  return destination;
}

function downloadBlob(blob: Blob, name: string) { const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = name; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
function chooseBrowserFile(accept: string[]): Promise<File | null> { return new Promise((resolve) => { const input = document.createElement("input"); input.type = "file"; input.accept = accept.join(","); input.onchange = () => resolve(input.files?.[0] ?? null); input.oncancel = () => resolve(null); input.click(); }); }

const quantityToNumber = (value: string): number | null => {
  const clean = value.trim().replace(/^noin\s+/i, "");
  const fractions: Record<string, number> = { "½": .5, "¼": .25, "¾": .75, "⅓": 1 / 3, "⅔": 2 / 3 };
  if (fractions[clean]) return fractions[clean];
  const mixedGlyph = clean.match(/^(\d+)([½¼¾⅓⅔])$/);
  if (mixedGlyph) return Number(mixedGlyph[1]) + fractions[mixedGlyph[2]];
  const mixed = clean.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed && Number(mixed[3])) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = clean.match(/^(\d+)\/(\d+)$/);
  if (fraction && Number(fraction[2])) return Number(fraction[1]) / Number(fraction[2]);
  const simple = clean.match(/^\s*(\d+(?:[.,]\d+)?)\s*$/);
  return simple ? Number(simple[1].replace(",", ".")) : null;
};

const decimalQuantityText = (value: string, amount: number | null): string => {
  if (amount === null || !/[½¼¾⅓⅔/]/.test(value)) return value;
  const prefix = /^\s*noin\s+/i.test(value) ? "noin " : "";
  return `${prefix}${new Intl.NumberFormat("fi-FI", { maximumFractionDigits: 3 }).format(amount)}`;
};

export function migrateIngredient(value: Partial<Ingredient> & { amount?: number | null }): Ingredient {
  const originalQuantity = value.quantityText ?? (value.amount === null || value.amount === undefined ? "" : new Intl.NumberFormat("fi-FI", { maximumFractionDigits: 3 }).format(value.amount));
  const amount = value.amount ?? quantityToNumber(originalQuantity);
  const quantityText = decimalQuantityText(originalQuantity, amount);
  return {
    id: value.id ?? createId(), quantityText, amount,
    unitId: value.unitId ?? null, unit: value.unit ?? "", name: value.name ?? "", note: value.note ?? "",
  };
}

export function migrateRecipe(value: Partial<Recipe>): Recipe {
  const defaults = createDefaultDatabase().recipes[0];
  const oldIngredients = (value.ingredients ?? []).map(migrateIngredient);
  const oldSteps = (value.steps ?? []).map((step) => ({ id: step.id ?? createId(), text: step.text ?? "" }));
  const sections: RecipeSection[] = Array.isArray(value.sections) && value.sections.length
    ? value.sections.map((section, index) => ({
      id: section.id ?? createId(), title: section.title ?? "", sortOrder: index, notes: section.notes ?? "",
      ingredients: (section.ingredients ?? []).map(migrateIngredient),
      instructionSteps: (section.instructionSteps ?? []).map((step) => ({ id: step.id ?? createId(), text: step.text ?? "" })),
    }))
    : [{ id: createId(), title: "", ingredients: oldIngredients, instructionSteps: oldSteps, notes: "", sortOrder: 0 }];
  const flat = flattenSections(sections);
  const now = new Date().toISOString();
  const rating = typeof value.rating === "number" && Number.isFinite(value.rating)
    ? Math.round(Math.max(0, Math.min(5, value.rating)) * 10) / 10
    : null;
  return {
    ...(defaults ?? {}),
    id: value.id ?? createId(), title: value.title ?? "", description: value.description ?? "", sections,
    ingredients: flat.ingredients, steps: flat.steps, servings: value.servings ?? null, prepMinutes: value.prepMinutes ?? null,
    cookMinutes: value.cookMinutes ?? null, cookTimeText: value.cookTimeText ?? "", totalMinutes: value.totalMinutes ?? null, temperature: value.temperature ?? "",
    categoryIds: value.categoryIds ?? [], tags: value.tags ?? [], favorite: value.favorite ?? false, images: value.images ?? [],
    source: value.source ?? "", notes: value.notes ?? "", rating, ratingComment: value.ratingComment ?? "", originalText: value.originalText ?? "", createdAt: value.createdAt ?? now,
    updatedAt: value.updatedAt ?? now, deletedAt: value.deletedAt ?? null, lastViewedAt: value.lastViewedAt ?? null,
    sync: { version: value.sync?.version ?? 1, updatedBy: value.sync?.updatedBy ?? "paikallinen", eTag: value.sync?.eTag ?? null, status: value.sync?.status ?? "local", lastSyncedAt: value.sync?.lastSyncedAt ?? null },
  };
}

export function migrateDatabase(input: Database): Database {
  const defaults = createDefaultDatabase();
  return {
    ...defaults,
    ...input,
    schemaVersion: 5,
    recipes: Array.isArray(input.recipes) ? input.recipes.map(migrateRecipe) : [],
    categories: Array.isArray(input.categories) && input.categories.length
      ? input.categories.map((category, index) => ({ ...category, sortOrder: category.sortOrder ?? index }))
      : defaults.categories,
    units: Array.isArray(input.units) && input.units.length
      ? [...input.units, ...defaults.units.filter((unit) => !input.units.some((existing) => existing.abbreviation.toLocaleLowerCase("fi-FI") === unit.abbreviation.toLocaleLowerCase("fi-FI"))).map((unit, index) => ({ ...unit, sortOrder: input.units.length + index }))]
      : defaults.units,
    settings: { ...defaults.settings, ...(input.settings ?? {}), theme: normalizeThemePreference(input.settings?.theme) },
    draft: input.draft ? migrateRecipe(input.draft) : null,
    families: Array.isArray(input.families) ? input.families : [],
    syncQueue: Array.isArray(input.syncQueue) ? input.syncQueue : [],
    conflicts: Array.isArray(input.conflicts) ? input.conflicts : [],
    history: Array.isArray(input.history) ? input.history : [],
  };
}
