import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from "@azure/msal-browser";

const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim() ?? "";
const scopes = ["openid", "profile", "offline_access", "Files.ReadWrite"];

export interface AuthState { configured: boolean; account: AccountInfo | null; }

class MicrosoftAuthService {
  private client = clientId ? new PublicClientApplication({ auth: { clientId, authority: "https://login.microsoftonline.com/consumers", redirectUri: import.meta.env.VITE_MICROSOFT_REDIRECT_URI || window.location.origin + window.location.pathname }, cache: { cacheLocation: "localStorage" } }) : null;
  async initialize(): Promise<AuthState> {
    if (!this.client) return { configured: false, account: null };
    await this.client.initialize(); const redirect = await this.client.handleRedirectPromise();
    const account = redirect?.account ?? this.client.getActiveAccount() ?? this.client.getAllAccounts()[0] ?? null;
    if (account) this.client.setActiveAccount(account); return { configured: true, account };
  }
  async signIn(): Promise<AccountInfo> {
    if (!this.client) throw new Error("Microsoft-kirjautumista ei ole vielä määritetty tälle asennukselle.");
    const result = await this.client.loginPopup({ scopes, prompt: "select_account" }); this.client.setActiveAccount(result.account); return result.account;
  }
  async accessToken(): Promise<string> {
    if (!this.client) throw new Error("Microsoft-kirjautumista ei ole määritetty.");
    const account = this.client.getActiveAccount() ?? this.client.getAllAccounts()[0]; if (!account) throw new Error("Kirjaudu ensin Microsoft-tilillä.");
    try { return (await this.client.acquireTokenSilent({ scopes, account })).accessToken; }
    catch (error) { if (!(error instanceof InteractionRequiredAuthError)) throw error; return (await this.client.acquireTokenPopup({ scopes, account })).accessToken; }
  }
  async signOut(): Promise<void> { if (this.client) await this.client.logoutPopup({ account: this.client.getActiveAccount() ?? undefined, postLogoutRedirectUri: window.location.href }); }
}

export const microsoftAuth = new MicrosoftAuthService();
