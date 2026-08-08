import type { Ingredient, Recipe } from "../types";

export function formatMinutes(minutes: number | null): string {
  if (!minutes || minutes <= 0) return "Ei ilmoitettu";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} t ${rest} min` : `${hours} t`;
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
  if (ingredient.amount !== null && ingredient.quantityText && /^\s*(?:noin\s+)?(?:\d+(?:[.,]\d+)?|[½¼¾⅓⅔]|\d+[½¼¾])\s*$/i.test(ingredient.quantityText)) {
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
  const units = "mg|kg|ml|cl|dl|rkl|tl|kpl|pkt|pss|prk|tlk|rasia|pullo|viipale|siivu|levy|nippu|g|l";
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
  return {
    id: crypto.randomUUID(),
    quantityText,
    amount: amount !== null && Number.isFinite(amount) ? amount : null,
    unitId: null,
    unit: match?.[2] ?? "",
    name: (match?.[3] || clean).trim(),
    note: "",
  };
}

export function totalMinutes(recipe: Pick<Recipe, "totalMinutes" | "prepMinutes" | "cookMinutes">): number | null {
  return recipe.totalMinutes ?? ((recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0) || null);
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return items;
  const result = [...items];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}
