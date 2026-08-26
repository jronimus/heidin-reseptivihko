import type { Category, Database, Ingredient, MeasurementUnit, Recipe, RecipeSection, RecipeStep } from "../types";

export const CATEGORY_COLORS = ["#9a4f58", "#b16f4e", "#6f7f57", "#557f83", "#75658b", "#a56d84", "#987a3e", "#667994", "#846954"];
const categoryNames = ["Pääruoat", "Keitot", "Salaatit", "Leivonnaiset", "Jälkiruoat", "Aamupalat", "Lisukkeet", "Kastikkeet", "Juomat"];
const unitNames = ["mg", "g", "kg", "ml", "cl", "dl", "l", "tl", "rkl", "kpl", "pkt", "pss", "prk", "tlk", "rasia", "pullo", "viipale", "siivu", "levy", "nippu", "ruukku", "ripaus"];

export const createId = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const createIngredient = (name = ""): Ingredient => ({ id: createId(), quantityText: "", amount: null, unitId: null, unit: "", name, note: "" });
export const createStep = (text = ""): RecipeStep => ({ id: createId(), text });
export const createSection = (title = "", sortOrder = 0): RecipeSection => ({ id: createId(), title, ingredients: [createIngredient()], instructionSteps: [createStep()], notes: "", sortOrder });

export const flattenSections = (sections: RecipeSection[]) => ({
  ingredients: sections.flatMap((section) => section.ingredients).filter((item) => item.name.trim()),
  steps: sections.flatMap((section) => section.instructionSteps).filter((item) => item.text.trim()),
});

export const normalizeRecipeSections = (recipe: Recipe): Recipe => {
  const sections = recipe.sections
    .map((section, index) => ({ ...section, sortOrder: index, notes: section.notes ?? "" }))
    .filter((section) => section.ingredients.some((item) => item.name.trim()) || section.instructionSteps.some((item) => item.text.trim()) || section.title.trim() || section.notes.trim());
  const safeSections = sections.length ? sections : [createSection()];
  return { ...recipe, sections: safeSections, ...flattenSections(safeSections) };
};

export const createEmptyRecipe = (): Recipe => {
  const now = new Date().toISOString();
  const sections = [createSection()];
  return {
    id: createId(), title: "", description: "", sections, ...flattenSections(sections), servings: null,
    prepMinutes: null, cookMinutes: null, cookTimeText: "", totalMinutes: null, temperature: "", categoryIds: [], tags: [],
    favorite: false, images: [], source: "", notes: "", rating: null, ratingComment: "", originalText: "", createdAt: now, updatedAt: now,
    deletedAt: null, lastViewedAt: null,
    sync: { version: 1, updatedBy: "paikallinen", eTag: null, status: "local", lastSyncedAt: null },
  };
};

export const defaultCategories = (): Category[] => categoryNames.map((name, index) => ({ id: `category-${index + 1}`, name, color: CATEGORY_COLORS[index], sortOrder: index }));
export const defaultUnits = (): MeasurementUnit[] => unitNames.map((abbreviation, index) => ({ id: `unit-${abbreviation}`, name: abbreviation, abbreviation, sortOrder: index }));

export const createDefaultDatabase = (): Database => ({
  schemaVersion: 5, recipes: [], categories: defaultCategories(), units: defaultUnits(),
  settings: { includeImagesInPrint: true, printLayout: "normal", lastBackupAt: null, viewMode: "grid", syncEnabled: false, theme: "system" },
  draft: null, families: [], activeFamilyId: null, syncQueue: [], conflicts: [], history: [],
});
