import type { Screen } from "../types";

export function screenFromUrl(input: string | URL): Screen {
  const url = typeof input === "string" ? new URL(input) : input;
  const view = url.searchParams.get("view");
  const id = url.searchParams.get("id")?.trim();
  if (view === "settings") return { name: "settings" };
  if (view === "categories") return { name: "categories" };
  if (view === "trash") return { name: "trash" };
  if (view === "import") return { name: "import" };
  if (view === "recipe" && id) return { name: "recipe", recipeId: id };
  if (view === "editor") return id ? { name: "editor", recipeId: id } : { name: "editor" };
  return { name: "home" };
}

export function screenToUrl(screen: Screen, currentHref: string): string {
  const url = new URL(currentHref);
  url.searchParams.delete("view");
  url.searchParams.delete("id");
  if (screen.name !== "home") url.searchParams.set("view", screen.name);
  if (screen.name === "recipe") url.searchParams.set("id", screen.recipeId);
  if (screen.name === "editor" && screen.recipeId) url.searchParams.set("id", screen.recipeId);
  return `${url.pathname}${url.search}${url.hash}`;
}
