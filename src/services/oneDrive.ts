import type { Family, FamilyRole, Recipe } from "../types";
import { createId } from "../data/defaultData";
import { GraphError, graphClient, type GraphClient } from "./graphClient";

export interface DriveItem { id: string; name: string; eTag?: string; folder?: unknown; parentReference?: { driveId?: string; path?: string }; remoteItem?: { id: string; name?: string; folder?: unknown; parentReference?: { driveId?: string; path?: string } }; deleted?: unknown; }
interface DeltaPage { value: DriveItem[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string; }
const encodePath = (value: string) => value.split("/").map(encodeURIComponent).join("/");
const familyRootName = "Heidin Reseptivihko Perheet";

export class OneDriveService {
  constructor(private graph: GraphClient = graphClient) {}
  private async createFolder(parent: string, name: string): Promise<DriveItem> { return this.graph.request(parent + "/children", { method: "POST", body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "rename" }) }); }
  async createFamily(name: string, ownerAccountId: string): Promise<Family> {
    const appRoot = await this.ensurePath(familyRootName); const familyId = createId();
    const root = await this.createFolder(`/me/drive/items/${appRoot.id}`, `${name} (${familyId.slice(0, 8)})`);
    for (const folder of ["recipes", "images", "thumbnails", "history", "trash", "settings", "members"]) await this.createFolder(`/me/drive/items/${root.id}`, folder);
    const family: Family = { id: familyId, name, ownerAccountId, driveId: root.parentReference?.driveId ?? "", rootItemId: root.id, role: "owner", members: [], deltaLink: null, lastSyncedAt: null };
    await this.putJson(family, "settings/family.json", family); return family;
  }
  async ensurePath(path: string): Promise<DriveItem> {
    try { return await this.graph.request(`/me/drive/root:/${encodePath(path)}`); }
    catch { return this.createFolder("/me/drive/root", path); }
  }
  async putRecipe(family: Family, recipe: Recipe): Promise<DriveItem> {
    try {
      const current = await this.getJson<Recipe>(family, `recipes/${recipe.id}.json`);
      let history: Recipe[] = [];
      try { history = (await this.getJson<Recipe[]>(family, `history/${recipe.id}.json`)).value; } catch { history = []; }
      await this.putJson(family, `history/${recipe.id}.json`, [current.value, ...history].slice(0, 20));
    } catch { /* A new recipe has no previous OneDrive version. */ }
    const remoteImages = [];
    for (const image of recipe.images) {
      const imagePath = `images/${recipe.id}/${image.id}.webp`; const thumbnailPath = `thumbnails/${recipe.id}/${image.id}.webp`;
      if (image.dataUrl.startsWith("data:")) await this.putDataUrl(family, imagePath, image.dataUrl);
      if (image.thumbnailDataUrl.startsWith("data:")) await this.putDataUrl(family, thumbnailPath, image.thumbnailDataUrl);
      remoteImages.push({ ...image, dataUrl: `onedrive:${imagePath}`, thumbnailDataUrl: `onedrive:${thumbnailPath}` });
    }
    return this.putJson(family, `recipes/${recipe.id}.json`, { ...recipe, images: remoteImages, sync: { ...recipe.sync, version: recipe.sync.version } }, recipe.sync.eTag);
  }
  private async putDataUrl(family: Family, path: string, dataUrl: string): Promise<DriveItem> {
    const [header, value] = dataUrl.split(",", 2); const mime = header.match(/^data:([^;]+)/)?.[1] ?? "application/octet-stream";
    const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    return this.graph.request(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}:/content`, { method: "PUT", headers: { "Content-Type": mime }, body: new Blob([bytes], { type: mime }) });
  }
  async putJson(family: Family, path: string, value: unknown, eTag?: string | null): Promise<DriveItem> {
    return this.graph.request(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}:/content`, { method: "PUT", headers: eTag ? { "If-Match": eTag } : {}, body: JSON.stringify(value, null, 2) });
  }
  async getJson<T>(family: Family, path: string): Promise<{ value: T; eTag: string | null }> {
    const item = await this.graph.request<DriveItem>(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}`);
    const value = await this.graph.request<T>(`/drives/${family.driveId}/items/${item.id}/content`); return { value, eTag: item.eTag ?? null };
  }
  async getRecipeByItem(family: Family, item: DriveItem): Promise<Recipe> {
    const recipe = await this.graph.request<Recipe>(`/drives/${family.driveId}/items/${item.id}/content`);
    const images = [];
    for (const image of recipe.images) {
      const load = async (reference: string) => { if (!reference.startsWith("onedrive:")) return reference; const bytes = await this.graph.bytes(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(reference.slice(9))}:/content`); let binary = ""; bytes.forEach((value) => { binary += String.fromCharCode(value); }); return `data:image/webp;base64,${btoa(binary)}`; };
      images.push({ ...image, dataUrl: await load(image.dataUrl), thumbnailDataUrl: await load(image.thumbnailDataUrl) });
    }
    return { ...recipe, images, sync: { ...recipe.sync, eTag: item.eTag ?? null, status: "synced", lastSyncedAt: new Date().toISOString() } };
  }
  async deletePath(family: Family, path: string, eTag?: string | null): Promise<void> {
    try { await this.graph.request(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}`, { method: "DELETE", headers: eTag ? { "If-Match": eTag } : {} }); } catch (error) { if (!(error instanceof Error) || !error.message.includes("404")) throw error; }
  }
  async invite(family: Family, email: string, role: Exclude<FamilyRole, "owner">): Promise<void> {
    await this.graph.request(`/drives/${family.driveId}/items/${family.rootItemId}/invite`, { method: "POST", body: JSON.stringify({ recipients: [{ email }], message: `Sinut on kutsuttu perheen ${family.name} reseptivihkoon.`, requireSignIn: true, sendInvitation: true, roles: [role === "editor" ? "write" : "read"] }) });
  }
  async sharedFamilies(): Promise<DriveItem[]> { const result = await this.graph.request<{ value: DriveItem[] }>("/me/drive/sharedWithMe?allowexternal=true"); return result.value; }
  private async ownedFamilyRoots(): Promise<DriveItem[]> {
    try {
      const result = await this.graph.request<{ value: DriveItem[] }>(`/me/drive/root:/${encodePath(familyRootName)}:/children?$select=id,name,folder,parentReference`);
      return result.value.filter((item) => item.folder);
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) return [];
      throw error;
    }
  }
  async discoverFamilies(username: string): Promise<Family[]> {
    const owned = (await this.ownedFamilyRoots()).map((item) => ({ item, owned: true }));
    const shared = (await this.sharedFamilies())
      .filter((item) => item.remoteItem?.id && item.remoteItem.parentReference?.driveId)
      .map((item) => ({ item, owned: false }));
    const discovered: Family[] = [];
    for (const candidate of [...owned, ...shared]) {
      const driveId = candidate.owned ? candidate.item.parentReference?.driveId : candidate.item.remoteItem?.parentReference?.driveId;
      const rootItemId = candidate.owned ? candidate.item.id : candidate.item.remoteItem?.id;
      if (!driveId || !rootItemId) continue;
      const placeholder: Family = { id: rootItemId, name: candidate.item.name, ownerAccountId: "", driveId, rootItemId, role: candidate.owned ? "owner" : "editor", members: [], deltaLink: null, lastSyncedAt: null };
      try {
        const stored = (await this.getJson<Family>(placeholder, "settings/family.json")).value;
        const memberRole = stored.members.find((member) => member.email.toLocaleLowerCase() === username.toLocaleLowerCase())?.role;
        discovered.push({
          ...stored,
          driveId,
          rootItemId,
          role: candidate.owned ? "owner" : memberRole ?? "editor",
          deltaLink: null,
          lastSyncedAt: null,
        });
      } catch {
        // Other shared OneDrive folders are expected and are not recipe families.
      }
    }
    return [...new Map(discovered.map((family) => [family.id, family])).values()];
  }
  private async children(family: Family, path: string): Promise<DriveItem[]> {
    let next = `/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}:/children?$select=id,name,eTag,deleted,parentReference`;
    const items: DriveItem[] = [];
    while (next) {
      const page = await this.graph.request<{ value: DriveItem[]; "@odata.nextLink"?: string }>(next);
      items.push(...page.value);
      next = page["@odata.nextLink"] ?? "";
    }
    return items;
  }
  async recipeItems(family: Family): Promise<DriveItem[]> { return (await this.children(family, "recipes")).filter((item) => item.name.endsWith(".json")); }
  async trashItems(family: Family): Promise<DriveItem[]> { return (await this.children(family, "trash")).filter((item) => item.name.endsWith(".json")); }
  async delta(family: Family): Promise<{ changes: DriveItem[]; deltaLink: string }> {
    let next = family.deltaLink ?? `/drives/${family.driveId}/items/${family.rootItemId}/delta`; const changes: DriveItem[] = []; let deltaLink = family.deltaLink ?? "";
    do { const page = await this.graph.request<DeltaPage>(next); changes.push(...page.value); next = page["@odata.nextLink"] ?? ""; deltaLink = page["@odata.deltaLink"] ?? deltaLink; } while (next);
    return { changes, deltaLink };
  }
}

export const oneDriveService = new OneDriveService();
