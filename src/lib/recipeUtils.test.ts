import { describe, expect, it } from "vitest";
import { parseIngredientLine, scaledAmount, totalMinutes } from "./recipeUtils";

describe("annosmäärän muuttaminen", () => {
  it("skaalaa numeerisen ainesmäärän", () => {
    expect(scaledAmount(2.5, 4, 8)).toBe(5);
  });

  it("jättää sanallisen määrän ennalleen", () => {
    expect(scaledAmount(null, 4, 8)).toBeNull();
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

  it.each(["1½", "1 1/2", "2–3", "noin 2", "ripaus", "maun mukaan"])("säilyttää vapaan määrän %s tekstinä", (quantity) => {
    expect(parseIngredientLine(`${quantity} tl suolaa`).quantityText).toBe(quantity);
  });
});

describe("kokonaisaika", () => {
  it("laskee valmistelu- ja kypsennysajan yhteen", () => {
    expect(totalMinutes({ totalMinutes: null, prepMinutes: 15, cookMinutes: 35 })).toBe(50);
  });

  it("käyttää erikseen annettua kokonaisaikaa", () => {
    expect(totalMinutes({ totalMinutes: 90, prepMinutes: 15, cookMinutes: 35 })).toBe(90);
  });
});
