import { invoke } from "@tauri-apps/api/core";
import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from "@azure/msal-browser";

const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim() ?? "";
const scopes = ["openid", "profile", "offline_access", "User.Read", "Files.ReadWrite"];
const settingsReturnKey = "heidin-reseptivihko:microsoft-return-settings";
const runningInTauri = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const microsoftAuthChangedEvent = "heidin-reseptivihko:microsoft-auth-changed";

function notifyAuthChanged(state: AuthState): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(microsoftAuthChangedEvent, { detail: state }));
}

export function shouldReturnToMicrosoftSettings(): boolean {
  if (runningInTauri()) return false;
  return window.sessionStorage.getItem(settingsReturnKey) === "1" || /(?:^|[&#])code=/.test(window.location.hash);
}

export interface AuthAccount {
  name: string;
  username: string;
  homeAccountId: string;
}

export interface AuthState {
  configured: boolean;
  account: AuthAccount | null;
}

function browserAccount(account: AccountInfo | null): AuthAccount | null {
  if (!account) return null;
  return {
    name: account.name ?? account.username,
    username: account.username,
    homeAccountId: account.homeAccountId,
  };
}

export function microsoftAuthErrorMessage(error: unknown): string {
  const value = error && typeof error === "object"
    ? `${"errorCode" in error ? String(error.errorCode) : ""} ${"message" in error ? String(error.message) : ""}`
    : String(error ?? "");
  if (value.includes("no_token_request_cache_error")) return "Kirjautumispyyntö oli vanhentunut. Päivitä sivu ja kokeile kirjautumista uudelleen.";
  if (value.includes("user_cancelled") || value.includes("user_canceled") || value.includes("access_denied")) return "Microsoft-kirjautuminen peruttiin.";
  if (value.includes("redirect_uri") || value.includes("AADSTS50011")) return "Microsoft-sovelluksen työpöytäkirjautumisen osoite puuttuu rekisteröinnistä.";
  return error instanceof Error ? error.message : value.trim() || "Microsoft-kirjautuminen epäonnistui.";
}

class MicrosoftAuthService {
  private browserClient: PublicClientApplication | null;
  private initialization: Promise<AuthState> | null = null;

  constructor() {
    this.browserClient = clientId && !runningInTauri()
      ? new PublicClientApplication({
        auth: {
          clientId,
          authority: "https://login.microsoftonline.com/consumers",
          redirectUri: import.meta.env.VITE_MICROSOFT_REDIRECT_URI || window.location.origin + window.location.pathname,
        },
        cache: { cacheLocation: "localStorage" },
      })
      : null;
  }

  async initialize(): Promise<AuthState> {
    if (!clientId) return { configured: false, account: null };
    if (!this.initialization) {
      this.initialization = (runningInTauri() ? this.initializeDesktop() : this.initializeBrowser()).catch((error) => {
        this.initialization = null;
        if (!runningInTauri() && microsoftAuthErrorMessage(error).startsWith("Kirjautumispyyntö")) {
          window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
        }
        throw error;
      });
    }
    return this.initialization;
  }

  private async initializeDesktop(): Promise<AuthState> {
    return invoke<AuthState>("microsoft_auth_state", { clientId });
  }

  private async initializeBrowser(): Promise<AuthState> {
    if (!this.browserClient) return { configured: false, account: null };
    try {
      await this.browserClient.initialize();
      const redirect = await this.browserClient.handleRedirectPromise();
      const account = redirect?.account ?? this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0] ?? null;
      if (account) this.browserClient.setActiveAccount(account);
      return { configured: true, account: browserAccount(account) };
    } finally {
      window.sessionStorage.removeItem(settingsReturnKey);
    }
  }

  async signIn(): Promise<AuthState | void> {
    if (!clientId) throw new Error("Microsoft-kirjautumista ei ole vielä määritetty tälle asennukselle.");
    if (runningInTauri()) {
      const state = await invoke<AuthState>("microsoft_sign_in", { clientId });
      this.initialization = Promise.resolve(state);
      notifyAuthChanged(state);
      return state;
    }
    if (!this.browserClient) throw new Error("Microsoft-kirjautumista ei ole vielä määritetty tälle sivulle.");
    window.sessionStorage.setItem(settingsReturnKey, "1");
    await this.browserClient.loginRedirect({ scopes, prompt: "select_account" });
  }

  async accessToken(): Promise<string> {
    if (!clientId) throw new Error("Microsoft-kirjautumista ei ole määritetty.");
    if (runningInTauri()) return invoke<string>("microsoft_access_token", { clientId });
    if (!this.browserClient) throw new Error("Microsoft-kirjautumista ei ole määritetty.");
    const account = this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0];
    if (!account) throw new Error("Kirjaudu ensin Microsoft-tilillä.");
    try {
      return (await this.browserClient.acquireTokenSilent({ scopes, account })).accessToken;
    } catch (error) {
      if (!(error instanceof InteractionRequiredAuthError)) throw error;
      return (await this.browserClient.acquireTokenPopup({ scopes, account })).accessToken;
    }
  }

  async signOut(): Promise<AuthState | void> {
    if (!clientId) return;
    if (runningInTauri()) {
      const state = await invoke<AuthState>("microsoft_sign_out");
      this.initialization = Promise.resolve(state);
      notifyAuthChanged(state);
      return state;
    }
    if (!this.browserClient) return;
    window.sessionStorage.setItem(settingsReturnKey, "1");
    await this.browserClient.logoutRedirect({
      account: this.browserClient.getActiveAccount() ?? undefined,
      postLogoutRedirectUri: window.location.origin + window.location.pathname,
    });
  }
}

export const microsoftAuth = new MicrosoftAuthService();
