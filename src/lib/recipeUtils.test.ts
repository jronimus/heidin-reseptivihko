import { describe, expect, it } from "vitest";
import { displayIngredientQuantity, findRecipeByTitle, formatCookTime, formatMinutes, normalizedRecipeTitle, parseDurationInput, parseIngredientLine, planRecipeImport, scaledAmount, totalMinutes } from "./recipeUtils";
import { createEmptyRecipe } from "../data/defaultData";

describe("annosmäärän muuttaminen", () => {
  it("skaalaa numeerisen ainesmäärän", () => {
    expect(scaledAmount(2.5, 4, 8)).toBe(5);
  });

  it("jättää sanallisen määrän ennalleen", () => {
    expect(scaledAmount(null, 4, 8)).toBeNull();
  });

  it("skaalaa myös yksiköttömän numeerisen määrän", () => {
    const ingredient = { ...createEmptyRecipe().sections[0].ingredients[0], quantityText: "1", amount: 1, unit: "" };
    expect(displayIngredientQuantity(ingredient, 10, 7)).toBe("0,7");
  });
});

describe("ainesosan tunnistus", () => {
  it("erottaa määrän, yksikön ja nimen", () => {
    const ingredient = parseIngredientLine("2,5 dl vehnäjauhoja");
    expect(ingredient.amount).toBe(2.5);
    expect(ingredient.unit).toBe("dl");
    expect(ingredient.name).toBe("vehnäjauhoja");
  });

  it("tunnistaa unicode-murtoluvun", () => {
    expect(parseIngredientLine("½ tl suolaa").amount).toBe(0.5);
  });

  it.each([["1½", "1,5"], ["1 1/2", "1,5"]])("muuntaa murtoluvun %s desimaaliksi", (quantity, expected) => {
    expect(parseIngredientLine(`${quantity} tl suolaa`).quantityText).toBe(expected);
  });

  it.each(["2–3", "noin 2", "ripaus", "maun mukaan"])("säilyttää vapaan määrän %s tekstinä", (quantity) => {
    expect(parseIngredientLine(`${quantity} tl suolaa`).quantityText).toBe(quantity);
  });

  it("säilyttää yksiköttömän sanallisen määrän eikä keksi yksikköä", () => {
    const ingredient = parseIngredientLine("puoli patonkia");
    expect(ingredient.quantityText).toBe("puoli");
    expect(ingredient.unit).toBe("");
    expect(ingredient.name).toBe("patonkia");
  });
});

describe("kokonaisaika", () => {
  it("laskee valmistelu- ja kypsennysajan yhteen", () => {
    expect(totalMinutes({ totalMinutes: null, prepMinutes: 15, cookMinutes: 35 })).toBe(50);
  });

  it("käyttää erikseen annettua kokonaisaikaa", () => {
    expect(totalMinutes({ totalMinutes: 90, prepMinutes: 15, cookMinutes: 35 })).toBe(90);
  });

  it("tunnistaa pitkän yksikön", () => {
    expect(parseIngredientLine("1 ruukku basilikaa")).toMatchObject({ quantityText: "1", unit: "ruukku", name: "basilikaa" });
  });

  it("säilyttää nollan oikeana kokonaisaikana", () => {
    expect(totalMinutes({ totalMinutes: null, prepMinutes: null, cookMinutes: 0 })).toBe(0);
  });
});

describe("kypsennysajan näyttö", () => {
  it.each([["15 min", 15], ["15–18 min", 18], ["20–25 min", 25], ["1 h – 1 h 15 min", 75], ["0", 0]] as const)("tunnistaa ajan %s", (value, expected) => {
    expect(parseDurationInput(value)).toBe(expected);
  });

  it("näyttää aikavälin muuttamatta sitä", () => {
    expect(formatCookTime("15–18 min", 18)).toBe("15–18 min");
  });

  it("erottaa puuttuvan ajan nollasta", () => {
    expect(formatMinutes(null)).toBe("Ei ilmoitettu");
    expect(formatMinutes(0)).toBe("0 min");
  });
});

describe("reseptin nimen vertailu", () => {
  it("ohittaa kirjainkoon ja ylimääräiset välilyönnit", () => {
    expect(normalizedRecipeTitle("  Grillilohi   ja Salaatti ")).toBe(normalizedRecipeTitle("grillilohi ja salaatti"));
  });

  it("löytää samalla nimellä jo tallennetun reseptin", () => {
    const existing = { ...createEmptyRecipe(), title: "Varhaisperunasalaatti" };
    expect(findRecipeByTitle([existing], " varhaisperunasalaatti ")?.id).toBe(existing.id);
  });

  it("siirtää saman reseptin toisen tuonnin vahvistusjonoon", () => {
    const first = { ...createEmptyRecipe(), title: "Varhaisperunasalaatti" };
    const second = { ...createEmptyRecipe(), title: "  VARHAISPERUNASALAATTI " };
    const plan = planRecipeImport([first, second], []);
    expect(plan.ready).toEqual([first]);
    expect(plan.duplicates).toHaveLength(1);
    expect(plan.duplicates[0].existing.id).toBe(first.id);
  });
});
