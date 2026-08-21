import { describe, expect, it } from "vitest";
import { AuthInteractionRequiredError, isInteractionRequired } from "./auth";

describe("Microsoft-kirjautumisen virheiden tulkinta", () => {
  it("tunnistaa virheet, jotka vaativat näkyvän kirjautumisen", () => {
    for (const errorCode of ["interaction_required", "login_required", "consent_required", "monitor_window_timeout", "no_account_error"]) {
      expect(isInteractionRequired({ errorCode })).toBe(true);
    }
    expect(isInteractionRequired(new AuthInteractionRequiredError())).toBe(true);
  });

  it("ei ohjaa käyttäjää Microsoftiin tavallisen verkkovirheen takia", () => {
    expect(isInteractionRequired(new TypeError("Failed to fetch"))).toBe(false);
    expect(isInteractionRequired({ errorCode: "post_request_failed" })).toBe(false);
    expect(isInteractionRequired({ errorCode: "endpoints_resolution_error" })).toBe(false);
  });
});
