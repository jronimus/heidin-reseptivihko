import { invoke } from "@tauri-apps/api/core";
import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from "@azure/msal-browser";

const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim() ?? "";
const scopes = ["openid", "profile", "offline_access", "User.Read", "Files.ReadWrite"];
const returnScreenKey = "heidin-reseptivihko:microsoft-return-screen";
const silentRetryKey = "heidin-reseptivihko:microsoft-silent-retry";
const runningInTauri = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const microsoftAuthChangedEvent = "heidin-reseptivihko:microsoft-auth-changed";

export interface AuthAccount {
  name: string;
  username: string;
  homeAccountId: string;
}

export interface AuthState {
  configured: boolean;
  account: AuthAccount | null;
  /** True when a cached account exists but Microsoft needs a visible sign-in before tokens work again. */
  needsInteraction: boolean;
}

/** Thrown when a background sync cannot get a token without showing Microsoft's sign-in page. */
export class AuthInteractionRequiredError extends Error {
  constructor(message = "Microsoft-kirjautuminen on vanhentunut. Kirjaudu uudelleen.") { super(message); }
}

function notifyAuthChanged(state: AuthState): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(microsoftAuthChangedEvent, { detail: state }));
}

/**
 * The screen the user was on before Microsoft redirected the browser away.
 * Sign-in is available everywhere now, so returning to Settings is no longer correct.
 */
export function takeReturnScreenUrl(): string | null {
  if (runningInTauri() || typeof window === "undefined") return null;
  const stored = window.sessionStorage.getItem(returnScreenKey);
  if (stored) window.sessionStorage.removeItem(returnScreenKey);
  return stored;
}

function rememberReturnScreen(): void {
  window.sessionStorage.setItem(returnScreenKey, `${window.location.pathname}${window.location.search}`);
}

function browserAccount(account: AccountInfo | null): AuthAccount | null {
  if (!account) return null;
  return { name: account.name ?? account.username, username: account.username, homeAccountId: account.homeAccountId };
}

export function microsoftAuthErrorMessage(error: unknown): string {
  if (error instanceof AuthInteractionRequiredError) return error.message;
  const value = error && typeof error === "object"
    ? `${"errorCode" in error ? String(error.errorCode) : ""} ${"message" in error ? String(error.message) : ""}`
    : String(error ?? "");
  if (value.includes("no_token_request_cache_error")) return "Kirjautumispyyntö oli vanhentunut. Päivitä sivu ja kokeile kirjautumista uudelleen.";
  if (value.includes("user_cancelled") || value.includes("user_canceled") || value.includes("access_denied")) return "Microsoft-kirjautuminen peruttiin.";
  if (value.includes("redirect_uri") || value.includes("AADSTS50011")) return "Microsoft-sovelluksen työpöytäkirjautumisen osoite puuttuu rekisteröinnistä.";
  return error instanceof Error ? error.message : value.trim() || "Microsoft-kirjautuminen epäonnistui.";
}

function isInteractionRequired(error: unknown): boolean {
  if (error instanceof InteractionRequiredAuthError || error instanceof AuthInteractionRequiredError) return true;
  const code = error && typeof error === "object" && "errorCode" in error ? String(error.errorCode) : "";
  // A blocked hidden frame or a missing account still means "ask the user", but a network or
  // parsing failure inside MSAL must not send the browser off to Microsoft.
  return /interaction_required|login_required|consent_required|monitor_window_timeout|iframe|no_account_error|no_token_request_cache_error/.test(code);
}

class MicrosoftAuthService {
  private browserClient: PublicClientApplication | null;
  private initialization: Promise<AuthState> | null = null;
  private state: AuthState = { configured: !!clientId, account: null, needsInteraction: false };

  constructor() {
    this.browserClient = clientId && !runningInTauri()
      ? new PublicClientApplication({
        auth: {
          clientId,
          authority: "https://login.microsoftonline.com/consumers",
          redirectUri: import.meta.env.VITE_MICROSOFT_REDIRECT_URI || window.location.origin + window.location.pathname,
        },
        // localStorage keeps the session across tabs and browser restarts, so signing in is a
        // one-off act rather than something the user repeats on every visit.
        cache: { cacheLocation: "localStorage" },
      })
      : null;
  }

  /** Latest known state without triggering any network work. */
  snapshot(): AuthState { return this.state; }

  private setState(next: AuthState): AuthState {
    this.state = next;
    notifyAuthChanged(next);
    return next;
  }

  async initialize(): Promise<AuthState> {
    if (!clientId) return this.state;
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
    const state = await invoke<Omit<AuthState, "needsInteraction">>("microsoft_auth_state", { clientId });
    return this.setState({ ...state, needsInteraction: false });
  }

  private async initializeBrowser(): Promise<AuthState> {
    if (!this.browserClient) return this.state;
    await this.browserClient.initialize();
    let redirect = null;
    let declined = false;
    try {
      redirect = await this.browserClient.handleRedirectPromise();
    } catch (error) {
      // A prompt=none attempt Microsoft turned down must never read as a sign-out: the cached
      // account is still valid for everything except fetching a new token, so keep showing the
      // user as signed in and ask only for the one visible step that is actually needed.
      if (!isInteractionRequired(error)) throw error;
      declined = true;
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
    }
    const account = redirect?.account ?? this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0] ?? null;
    if (account) this.browserClient.setActiveAccount(account);
    if (redirect?.accessToken) window.sessionStorage.removeItem(silentRetryKey);
    return this.setState({ configured: true, account: browserAccount(account), needsInteraction: declined && !!account });
  }

  async signIn(): Promise<AuthState | void> {
    if (!clientId) throw new Error("Microsoft-kirjautumista ei ole vielä määritetty tälle asennukselle.");
    if (runningInTauri()) {
      const state = await invoke<Omit<AuthState, "needsInteraction">>("microsoft_sign_in", { clientId });
      this.initialization = Promise.resolve({ ...state, needsInteraction: false });
      return this.setState({ ...state, needsInteraction: false });
    }
    if (!this.browserClient) throw new Error("Microsoft-kirjautumista ei ole vielä määritetty tälle sivulle.");
    rememberReturnScreen();
    const known = this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0] ?? null;
    /**
     * "select_account" is kept even for a known user, because Microsoft only asks "Pysytäänkö
     * kirjautuneena?" as part of a full sign-in. Answering yes sets the signin_state=kmsi claim,
     * and MSAL stores the session so it survives a browser restart; without that claim it encrypts
     * the cache behind a cookie that dies when the browser closes. Skipping the prompt here would
     * make a lasting session impossible to establish. The login hint saves retyping the address.
     */
    await this.browserClient.loginRedirect({
      scopes,
      prompt: "select_account",
      ...(known ? { loginHint: known.username } : {}),
    });
  }

  /**
   * Renews the session without user interaction when Microsoft's own session is still alive.
   * Returns false when a visible sign-in is unavoidable.
   */
  async restoreSession(): Promise<boolean> {
    if (!clientId || runningInTauri()) return !!(await this.initialize()).account;
    const state = await this.initialize();
    if (!state.account) return false;
    try {
      await this.accessToken();
      return true;
    } catch (error) {
      if (!isInteractionRequired(error)) throw error;
      return false;
    }
  }

  /**
   * Last resort before asking the user: bounce through Microsoft without a prompt. When the
   * browser still holds a Microsoft session this returns silently with fresh tokens, and it is
   * attempted at most once per browser session so a failure can never loop.
   */
  async attemptSilentRedirect(): Promise<boolean> {
    if (!this.browserClient || runningInTauri()) return false;
    if (window.sessionStorage.getItem(silentRetryKey)) return false;
    const account = this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0];
    if (!account) return false;
    window.sessionStorage.setItem(silentRetryKey, "1");
    rememberReturnScreen();
    await this.browserClient.acquireTokenRedirect({ scopes, account, loginHint: account.username, prompt: "none" });
    return true;
  }

  async accessToken(): Promise<string> {
    if (!clientId) throw new Error("Microsoft-kirjautumista ei ole määritetty.");
    if (runningInTauri()) return invoke<string>("microsoft_access_token", { clientId });
    if (!this.browserClient) throw new Error("Microsoft-kirjautumista ei ole määritetty.");
    const account = this.browserClient.getActiveAccount() ?? this.browserClient.getAllAccounts()[0];
    if (!account) throw new AuthInteractionRequiredError("Kirjaudu ensin Microsoft-tilillä.");
    try {
      const result = await this.browserClient.acquireTokenSilent({ scopes, account });
      if (this.state.needsInteraction) this.setState({ ...this.state, needsInteraction: false });
      window.sessionStorage.removeItem(silentRetryKey);
      return result.accessToken;
    } catch (error) {
      if (!isInteractionRequired(error)) throw error;
    }
    try {
      // A hidden frame against Microsoft's live session avoids a popup that background sync could never open.
      const result = await this.browserClient.ssoSilent({ scopes, account, loginHint: account.username });
      if (result.account) this.browserClient.setActiveAccount(result.account);
      this.setState({ configured: true, account: browserAccount(result.account ?? account), needsInteraction: false });
      window.sessionStorage.removeItem(silentRetryKey);
      return result.accessToken;
    } catch (error) {
      if (!isInteractionRequired(error)) throw error;
      this.setState({ ...this.state, account: browserAccount(account), needsInteraction: true });
      throw new AuthInteractionRequiredError();
    }
  }

  async signOut(): Promise<AuthState | void> {
    if (!clientId) return;
    if (runningInTauri()) {
      const state = await invoke<Omit<AuthState, "needsInteraction">>("microsoft_sign_out");
      this.initialization = Promise.resolve({ ...state, needsInteraction: false });
      return this.setState({ ...state, needsInteraction: false });
    }
    if (!this.browserClient) return;
    window.sessionStorage.removeItem(silentRetryKey);
    rememberReturnScreen();
    await this.browserClient.logoutRedirect({
      account: this.browserClient.getActiveAccount() ?? undefined,
      postLogoutRedirectUri: window.location.origin + window.location.pathname,
    });
  }
}

export const microsoftAuth = new MicrosoftAuthService();
export { isInteractionRequired };
