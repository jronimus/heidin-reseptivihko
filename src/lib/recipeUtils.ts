import type { Ingredient, Recipe } from "../types";

export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return "Ei ilmoitettu";
  if (minutes <= 0) return "0 min";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} t ${rest} min` : `${hours} t`;
}

function parseDurationPart(value: string, inheritedUnit: "minutes" | "hours" | null): number | null {
  const clean = value.trim().toLocaleLowerCase("fi-FI");
  const hours = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:h|t|tunt(?:i|ia))/i);
  const minutes = clean.match(/(\d+(?:[.,]\d+)?)\s*min/i);
  if (hours || minutes) return Math.round((hours ? Number(hours[1].replace(",", ".")) * 60 : 0) + (minutes ? Number(minutes[1].replace(",", ".")) : 0));
  const bare = clean.match(/^\d+(?:[.,]\d+)?$/);
  if (!bare) return null;
  const numeric = Number(bare[0].replace(",", "."));
  return Math.round(inheritedUnit === "hours" ? numeric * 60 : numeric);
}

/** Returns the end of a duration range for sorting and total-time estimates. */
export function parseDurationInput(value: string): number | null {
  const clean = value.trim();
  if (!clean) return null;
  const parts = clean.split(/\s*[–—-]\s*/).filter(Boolean);
  const last = parts.at(-1) ?? clean;
  const inheritedUnit = /(?:h|t|tunt(?:i|ia))\b/i.test(last) && !/min/i.test(last) ? "hours" : "minutes";
  const parsed = parts.map((part) => parseDurationPart(part, inheritedUnit)).filter((item): item is number => item !== null);
  return parsed.length ? Math.max(...parsed) : null;
}

export function formatCookTime(cookTimeText: string | null | undefined, cookMinutes: number | null): string {
  const text = (cookTimeText ?? "").trim();
  if (!text) return formatMinutes(cookMinutes);
  return /^\d+(?:[.,]\d+)?$/.test(text) ? `${text} min` : text;
}

export function formatDate(value: string | null): string {
  if (!value) return "Ei vielä";
  return new Intl.DateTimeFormat("fi-FI", { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(value));
}

export function scaledAmount(amount: number | null, originalServings: number | null, servings: number): number | null {
  if (amount === null || !originalServings || originalServings <= 0) return amount;
  return Math.round((amount * servings / originalServings) * 100) / 100;
}

export function displayAmount(value: number | null): string {
  if (value === null) return "";
  return new Intl.NumberFormat("fi-FI", { maximumFractionDigits: 2 }).format(value);
}

export function displayIngredientQuantity(ingredient: Ingredient, originalServings: number | null, servings: number): string {
  if (ingredient.amount !== null && /^\s*(?:noin\s+)?\d+(?:[.,]\d+)?\s*$/i.test(ingredient.quantityText)) {
    const prefix = /^\s*noin\s+/i.test(ingredient.quantityText) ? "noin " : "";
    return `${prefix}${displayAmount(scaledAmount(ingredient.amount, originalServings, servings))}`;
  }
  return ingredient.quantityText;
}

export function recipeSearchText(recipe: Recipe, categoryNames: string[]): string {
  return [
    recipe.title, recipe.description, recipe.notes, recipe.source,
    recipe.tags.join(" "), categoryNames.join(" "),
    recipe.sections.map((section) => `${section.title} ${section.notes} ${section.ingredients.map((item) => `${item.name} ${item.note}`).join(" ")} ${section.instructionSteps.map((step) => step.text).join(" ")}`).join(" "),
  ].join(" ").toLocaleLowerCase("fi-FI");
}

export function parseIngredientLine(line: string): Ingredient {
  const clean = line.replace(/^[•*\-–—]\s*/, "").trim();
  const units = "mg|kg|ml|cl|dl|rkl|tl|kpl|pkt|pss|prk|tlk|rasia|pullo|viipale|siivu|levy|nippu|ruukku|ripaus|g|l";
  const quantityPattern = "(?:noin\\s+)?(?:\\d+\\s+\\d+\\/\\d+|\\d+[½¼¾⅓⅔]|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[–-]\\s*\\d+(?:[.,]\\d+)?)?|[½¼¾⅓⅔]|puoli|puolikas|ripaus|maun\\s+mukaan)";
  const match = clean.match(new RegExp(`^(${quantityPattern})?\\s*(${units})?\\s*(.*)$`, "i"));
  const quantityText = match?.[1]?.trim() ?? "";
  const fractionMap: Record<string, number> = { "½": .5, "¼": .25, "¾": .75, "⅓": 1 / 3, "⅔": 2 / 3 };
  const numericText = quantityText.replace(/^noin\s+/i, "");
  let amount: number | null = null;
  if (fractionMap[numericText]) amount = fractionMap[numericText];
  else if (/^\d+[½¼¾⅓⅔]$/.test(numericText)) amount = Number(numericText.slice(0, -1)) + (fractionMap[numericText.slice(-1)] ?? 0);
  else if (/^\d+\s+\d+\/\d+$/.test(numericText)) { const [whole, fraction] = numericText.split(/\s+/); const [a, b] = fraction.split("/").map(Number); amount = Number(whole) + a / b; }
  else if (/^\d+\/\d+$/.test(numericText)) { const [a, b] = numericText.split("/").map(Number); amount = a / b; }
  else if (/^\d+(?:[.,]\d+)?$/.test(numericText)) amount = Number(numericText.replace(",", "."));
  const decimalQuantity = amount !== null && Number.isFinite(amount)
    ? `${/^noin\s+/i.test(quantityText) ? "noin " : ""}${displayAmount(amount)}`
    : quantityText;
  return {
    id: crypto.randomUUID(),
    quantityText: decimalQuantity,
    amount: amount !== null && Number.isFinite(amount) ? amount : null,
    unitId: null,
    unit: match?.[2] ?? "",
    name: (match?.[3] || clean).trim(),
    note: "",
  };
}

export function totalMinutes(recipe: Pick<Recipe, "totalMinutes" | "prepMinutes" | "cookMinutes">): number | null {
  if (recipe.totalMinutes !== null) return recipe.totalMinutes;
  if (recipe.prepMinutes === null && recipe.cookMinutes === null) return null;
  return (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0);
}

export function normalizedRecipeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLocaleLowerCase("fi-FI");
}

export function findRecipeByTitle(recipes: Recipe[], title: string, excludeId?: string): Recipe | undefined {
  const normalized = normalizedRecipeTitle(title);
  return recipes.find((recipe) => !recipe.deletedAt && recipe.id !== excludeId && normalizedRecipeTitle(recipe.title) === normalized);
}

export function planRecipeImport(incoming: Recipe[], existingRecipes: Recipe[]): { ready: Recipe[]; duplicates: { incoming: Recipe; existing: Recipe }[] } {
  const known = new Map(existingRecipes.filter((recipe) => !recipe.deletedAt).map((recipe) => [normalizedRecipeTitle(recipe.title), recipe]));
  const ready: Recipe[] = [];
  const duplicates: { incoming: Recipe; existing: Recipe }[] = [];
  for (const recipe of incoming) {
    const key = normalizedRecipeTitle(recipe.title);
    const existing = known.get(key);
    if (existing) duplicates.push({ incoming: recipe, existing });
    else { ready.push(recipe); known.set(key, recipe); }
  }
  return { ready, duplicates };
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return items;
  const result = [...items];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}
