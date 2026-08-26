import { describe, expect, it } from "vitest";
import { migrateDatabase } from "./storage";
import { createDefaultDatabase, createEmptyRecipe } from "../data/defaultData";
import type { Database } from "../types";

describe("tietokannan v5-migraatio", () => {
  it("muuttaa vanhan yksiosaisen reseptin yhdeksi nimeämättömäksi osioksi", () => {
    const legacy = { schemaVersion: 1, recipes: [{ id: "r1", title: "Keitto", ingredients: [{ id: "i1", amount: 1.5, unit: "l", name: "vettä", note: "" }], steps: [{ id: "s1", text: "Keitä." }] }], categories: [], settings: {}, draft: null } as unknown as Database;
    const migrated = migrateDatabase(legacy);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.recipes[0].sections).toHaveLength(1);
    expect(migrated.recipes[0].sections[0].title).toBe("");
    expect(migrated.recipes[0].sections[0].ingredients[0].quantityText).toBe("1,5");
    expect(migrated.units.length).toBeGreaterThan(10);
  });

  it("säilyttää arvion ja lisää vanhalle reseptille tyhjän arvioinnin", () => {
    const legacy = { schemaVersion: 2, recipes: [{ id: "r1", title: "Keitto", rating: 4.26, ratingComment: "Teen uudelleen." }, { id: "r2", title: "Piiras" }], categories: [], settings: {}, draft: null } as unknown as Database;
    const migrated = migrateDatabase(legacy);
    expect(migrated.recipes[0]).toMatchObject({ rating: 4.3, ratingComment: "Teen uudelleen." });
    expect(migrated.recipes[1]).toMatchObject({ rating: null, ratingComment: "" });
  });

  it("lisää vanhalle reseptille turvallisesti tyhjän kypsennysaikatekstin", () => {
    const legacy = { schemaVersion: 3, recipes: [{ id: "r1", title: "Keitto", cookMinutes: 0 }], categories: [], settings: {}, draft: null } as unknown as Database;
    expect(migrateDatabase(legacy).recipes[0]).toMatchObject({ cookMinutes: 0, cookTimeText: "" });
  });

  it("luo uuden aineksen määrä- ja yksikkökentät tyhjinä", () => {
    const ingredient = createEmptyRecipe().sections[0].ingredients[0];
    expect(ingredient).toMatchObject({ quantityText: "", amount: null, unit: "", unitId: null });
  });

  it.each([["½", "0,5", 0.5], ["1½", "1,5", 1.5], ["2 1/2", "2,5", 2.5]])("muuntaa vanhan määrän %s desimaalimuotoon dataa kadottamatta", (quantityText, expectedText, expectedAmount) => {
    const recipe = createEmptyRecipe();
    recipe.sections[0].ingredients[0] = { ...recipe.sections[0].ingredients[0], quantityText, amount: null, name: "jauhoja" };
    const migrated = migrateDatabase({ ...createDefaultDatabase(), schemaVersion: 4, recipes: [recipe] });
    expect(migrated.recipes[0].sections[0].ingredients[0]).toMatchObject({ quantityText: expectedText, amount: expectedAmount, name: "jauhoja" });
  });
});
