import { microsoftAuth } from "./auth";

export class GraphError extends Error { constructor(message: string, readonly status: number, readonly body: unknown) { super(message); } }

export class GraphClient {
  constructor(private readonly getToken = () => microsoftAuth.accessToken()) {}
  async request<T>(pathOrUrl: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getToken(); const url = pathOrUrl.startsWith("http") ? pathOrUrl : `https://graph.microsoft.com/v1.0${pathOrUrl}`;
    const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body && !(init.body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...init.headers } });
    if (!response.ok) { let body: unknown; try { body = await response.json(); } catch { body = await response.text(); } throw new GraphError(`OneDrive-pyyntö epäonnistui (${response.status}).`, response.status, body); }
    if (response.status === 204) return undefined as T;
    const type = response.headers.get("content-type") ?? ""; return (type.includes("json") ? response.json() : response.text()) as Promise<T>;
  }
  async bytes(pathOrUrl: string): Promise<Uint8Array> {
    const token = await this.getToken(); const url = pathOrUrl.startsWith("http") ? pathOrUrl : `https://graph.microsoft.com/v1.0${pathOrUrl}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new GraphError(`OneDrive-tiedoston lataus epäonnistui (${response.status}).`, response.status, await response.text());
    return new Uint8Array(await response.arrayBuffer());
  }
}

export const graphClient = new GraphClient();
