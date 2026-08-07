import { microsoftAuth } from "./auth";
import { invoke } from "@tauri-apps/api/core";

const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim() ?? "";
const runningInTauri = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface DesktopGraphResponse {
  status: number;
  contentType: string;
  bodyBase64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export class GraphError extends Error { constructor(message: string, readonly status: number, readonly body: unknown) { super(message); } }

export class GraphClient {
  constructor(private readonly getToken = () => microsoftAuth.accessToken()) {}
  private async desktopRequest(pathOrUrl: string, init: RequestInit = {}): Promise<DesktopGraphResponse> {
    let bodyBase64: string | null = null;
    if (typeof init.body === "string") bodyBase64 = bytesToBase64(new TextEncoder().encode(init.body));
    else if (init.body instanceof Blob) bodyBase64 = bytesToBase64(new Uint8Array(await init.body.arrayBuffer()));
    const requestHeaders = new Headers(init.headers);
    if (init.body && !(init.body instanceof Blob) && !requestHeaders.has("Content-Type")) requestHeaders.set("Content-Type", "application/json");
    const headers = Object.fromEntries(requestHeaders.entries());
    try {
      return await invoke<DesktopGraphResponse>("microsoft_graph_request", {
        clientId,
        pathOrUrl,
        method: init.method ?? "GET",
        headers,
        bodyBase64,
      });
    } catch (error) {
      throw new Error(typeof error === "string" ? error : error instanceof Error ? error.message : "OneDrive-yhteyttä ei voitu muodostaa.");
    }
  }
  async request<T>(pathOrUrl: string, init: RequestInit = {}): Promise<T> {
    if (runningInTauri()) {
      const response = await this.desktopRequest(pathOrUrl, init);
      const text = new TextDecoder().decode(base64ToBytes(response.bodyBase64));
      let body: unknown = text;
      if (text && (response.contentType.includes("json") || /^[\s]*[\[{]/.test(text))) {
        try { body = JSON.parse(text); } catch { body = text; }
      }
      if (response.status < 200 || response.status >= 300) throw new GraphError(`OneDrive-pyyntö epäonnistui (${response.status}).`, response.status, body);
      if (response.status === 204 || !text) return undefined as T;
      return body as T;
    }
    const token = await this.getToken(); const url = pathOrUrl.startsWith("http") ? pathOrUrl : `https://graph.microsoft.com/v1.0${pathOrUrl}`;
    const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body && !(init.body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...init.headers } });
    if (!response.ok) { let body: unknown; try { body = await response.json(); } catch { body = await response.text(); } throw new GraphError(`OneDrive-pyyntö epäonnistui (${response.status}).`, response.status, body); }
    if (response.status === 204) return undefined as T;
    const type = response.headers.get("content-type") ?? ""; return (type.includes("json") ? response.json() : response.text()) as Promise<T>;
  }
  async bytes(pathOrUrl: string): Promise<Uint8Array> {
    if (runningInTauri()) {
      const response = await this.desktopRequest(pathOrUrl);
      const bytes = base64ToBytes(response.bodyBase64);
      if (response.status < 200 || response.status >= 300) throw new GraphError(`OneDrive-tiedoston lataus epäonnistui (${response.status}).`, response.status, new TextDecoder().decode(bytes));
      return bytes;
    }
    const token = await this.getToken(); const url = pathOrUrl.startsWith("http") ? pathOrUrl : `https://graph.microsoft.com/v1.0${pathOrUrl}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new GraphError(`OneDrive-tiedoston lataus epäonnistui (${response.status}).`, response.status, await response.text());
    return new Uint8Array(await response.arrayBuffer());
  }
}

export const graphClient = new GraphClient();
