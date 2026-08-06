import { describe, expect, it } from "vitest";
import type { Screen } from "../types";
import { screenFromUrl, screenToUrl } from "./navigation";

describe("näkymän URL-tila", () => {
  const screens: Screen[] = [
    { name: "home" }, { name: "settings" }, { name: "categories" }, { name: "trash" }, { name: "import" },
    { name: "recipe", recipeId: "resepti-1" }, { name: "editor" }, { name: "editor", recipeId: "resepti-2" },
  ];

  it.each(screens)("säilyttää näkymän päivityksessä: $name", (screen) => {
    const path = screenToUrl(screen, "https://example.test/heidin-reseptivihko/");
    expect(screenFromUrl(new URL(path, "https://example.test"))).toEqual(screen);
  });

  it("säilyttää Microsoft-palautuksen hashin", () => {
    expect(screenToUrl({ name: "settings" }, "http://localhost:1420/#code=abc")).toBe("/?view=settings#code=abc");
  });

  it("palaa turvallisesti etusivulle virheellisestä reseptiosoitteesta", () => {
    expect(screenFromUrl("https://example.test/?view=recipe")).toEqual({ name: "home" });
  });
});
