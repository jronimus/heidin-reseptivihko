import { describe, expect, it } from "vitest";
import { migrateDatabase } from "./storage";
import type { Database } from "../types";

describe("tietokannan v3-migraatio", () => {
  it("muuttaa vanhan yksiosaisen reseptin yhdeksi nimeämättömäksi osioksi", () => {
    const legacy = { schemaVersion: 1, recipes: [{ id: "r1", title: "Keitto", ingredients: [{ id: "i1", amount: 1.5, unit: "l", name: "vettä", note: "" }], steps: [{ id: "s1", text: "Keitä." }] }], categories: [], settings: {}, draft: null } as unknown as Database;
    const migrated = migrateDatabase(legacy);
    expect(migrated.schemaVersion).toBe(3);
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
});
