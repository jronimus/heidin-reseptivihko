import { describe, expect, it } from "vitest";
import { parseRecipeBlocks, parseRecipeText } from "./wordImport";

describe("Word-reseptin tekstin tunnistus", () => {
  it("tunnistaa reseptin perusrakenteen", () => {
    const recipe = parseRecipeText(`Mamman pannukakku

Annosmäärä: 6
Valmisteluaika: 10 min
Kypsennysaika: 30 min
Lämpötila: 225 °C

Ainekset
4 dl maitoa
2 kpl kananmunia
2 dl vehnäjauhoja

Valmistusohje
1. Sekoita ainekset.
2. Paista uunissa.`, "pannukakku.docx");

    expect(recipe.title).toBe("Mamman pannukakku");
    expect(recipe.servings).toBe(6);
    expect(recipe.ingredients).toHaveLength(3);
    expect(recipe.steps).toHaveLength(2);
    expect(recipe.totalMinutes).toBe(40);
    expect(recipe.temperature).toBe("225 °C");
  });

  it("säilyttää tuntemattoman sisällön muistiinpanoissa ja alkuperäistekstin", () => {
    const source = "Sienikeitto\nTämä rivi ei kuulu tunnistettuun osioon\nAinekset\n1 l vettä";
    const recipe = parseRecipeText(source, "keitto.docx");
    expect(recipe.notes).toContain("Tämä rivi ei kuulu tunnistettuun osioon");
    expect(recipe.originalText).toBe(source);
  });

  it("tunnistaa kuudelle hengelle annosmääräksi eikä epäselväksi sisällöksi", () => {
    const recipe = parseRecipeText("Lohipasta\nKuudelle hengelle\nAinekset\npuoli patonkia\nValmistus\nTarjoile.", "lohipasta.docx");
    expect(recipe.servings).toBe(6);
    expect(recipe.notes).not.toContain("Kuudelle hengelle");
    expect(recipe.ingredients[0]).toMatchObject({ quantityText: "puoli", unit: "", name: "patonkia" });
  });

  it("säilyttää kypsennysajan aikavälin kokonaisena", () => {
    const recipe = parseRecipeText("Salaatti\nKypsennysaika: 1 h – 1 h 15 min\nAinekset\n1 ruukku salaattia\nValmistus\nSekoita.", "salaatti.docx");
    expect(recipe.cookTimeText).toBe("1 h – 1 h 15 min");
    expect(recipe.cookMinutes).toBe(75);
  });

  it("yhdistää aines- ja valmistusosion samojen muotoiltujen alaotsikoiden alle", () => {
    const recipe = parseRecipeBlocks([
      { text: "Täytekakku", kind: "heading", level: 1 },
      { text: "Ainekset", kind: "heading", level: 2 },
      { text: "Kakkupohja", kind: "bold" },
      { text: "3 kpl kananmunia", kind: "list" },
      { text: "Marjainen täyte", kind: "bold" },
      { text: "2 dl kermaa", kind: "list" },
      { text: "Valmistus", kind: "heading", level: 2 },
      { text: "Kakkupohja", kind: "bold" },
      { text: "Vatkaa munat.", kind: "list" },
      { text: "Marjaisen täytteen", kind: "bold" },
      { text: "Vatkaa kerma.", kind: "list" },
    ], "Täytekakku\nAinekset\nKakkupohja\n3 kpl kananmunia\nValmistus\nKakkupohja\nVatkaa munat.", "kakku.docx");
    expect(recipe.sections).toHaveLength(2);
    expect(recipe.sections[0].ingredients[0].name).toBe("kananmunia");
    expect(recipe.sections[0].instructionSteps[0].text).toBe("Vatkaa munat.");
    expect(recipe.sections[1].instructionSteps[0].text).toBe("Vatkaa kerma.");
  });

  it("ei tee riskialtista yhden sanan sumeaa osioyhdistystä", () => {
    const recipe = parseRecipeBlocks([
      { text: "Piiras", kind: "heading" }, { text: "Ainekset", kind: "heading" },
      { text: "Pohja", kind: "bold" }, { text: "1 dl jauhoja", kind: "list" },
      { text: "Valmistus", kind: "heading" }, { text: "Pohjan", kind: "bold" }, { text: "Sekoita.", kind: "list" },
    ], "Piiras", "piiras.docx");
    expect(recipe.sections).toHaveLength(2);
  });
});
