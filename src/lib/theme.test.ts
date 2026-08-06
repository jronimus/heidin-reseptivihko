import { describe, expect, it } from "vitest";
import { normalizeThemePreference, resolveTheme } from "./theme";

describe("teeman valinta", () => {
  it("käyttää järjestelmän tummaa tilaa automaattisessa asetuksessa", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("säilyttää käyttäjän oman valinnan", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("korjaa vanhan tai tuntemattoman asetuksen automaattiseksi", () => {
    expect(normalizeThemePreference(undefined)).toBe("system");
    expect(normalizeThemePreference("sepia")).toBe("system");
  });
});
