import type { Family, FamilyRole, Recipe, RecipeImage } from "../types";
import { createId } from "../data/defaultData";
import { GraphError, graphClient, type GraphClient } from "./graphClient";
import { migrateRecipe } from "../lib/storage";

export interface DriveItem { id: string; name?: string; eTag?: string; folder?: unknown; parentReference?: { driveId?: string; path?: string }; remoteItem?: { id: string; name?: string; folder?: unknown; parentReference?: { driveId?: string; path?: string } }; deleted?: unknown; }
interface DeltaPage { value: DriveItem[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string; }
export interface FamilyChanges { recipes: DriveItem[]; trash: DriveItem[]; deltaLink: string; fullResync: boolean; }
const encodePath = (value: string) => value.split("/").map(encodeURIComponent).join("/");
const familyRootName = "Heidin Reseptivihko Perheet";
const deltaSelect = "$select=id,name,eTag,deleted,parentReference,file,folder";

/** Runs the tasks a few at a time so a first sync of many recipes is not one long serial queue. */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

const parentFolder = (item: DriveItem): string => (item.parentReference?.path ?? "").split("/").pop() ?? "";

/**
 * The recipe id a drive item stands for, or null when the item is not a recipe file. Delta can
 * return entries without a name — notably some deletions — so the name is never assumed.
 */
export const recipeIdOf = (item: DriveItem): string | null =>
  item.name?.endsWith(".json") ? item.name.replace(/\.json$/, "") : null;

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
  /** Single-request read for callers that do not need the file's eTag. */
  async getJsonContent<T>(family: Family, path: string): Promise<T> {
    return this.graph.request<T>(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}:/content`);
  }
  async getJson<T>(family: Family, path: string): Promise<{ value: T; eTag: string | null }> {
    const item = await this.graph.request<DriveItem>(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(path)}`);
    const value = await this.graph.request<T>(`/drives/${family.driveId}/items/${item.id}/content`); return { value, eTag: item.eTag ?? null };
  }
  /**
   * Downloads a recipe. Image bytes already held locally are reused, so an edit to a recipe's
   * text never re-downloads its photos — by far the slowest part of a sync.
   */
  async getRecipeByItem(family: Family, item: DriveItem, cached: RecipeImage[] = []): Promise<Recipe> {
    const recipe = migrateRecipe(await this.graph.request<Recipe>(`/drives/${family.driveId}/items/${item.id}/content`));
    const cachedById = new Map(cached.map((image) => [image.id, image]));
    const load = async (reference: string, local: string | undefined) => {
      if (!reference.startsWith("onedrive:")) return reference;
      if (local && !local.startsWith("onedrive:")) return local;
      const bytes = await this.graph.bytes(`/drives/${family.driveId}/items/${family.rootItemId}:/${encodePath(reference.slice(9))}:/content`);
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      return `data:image/webp;base64,${btoa(binary)}`;
    };
    const images = await mapWithConcurrency(recipe.images, 4, async (image) => {
      const local = cachedById.get(image.id);
      return {
        ...image,
        dataUrl: await load(image.dataUrl, local?.dataUrl),
        thumbnailDataUrl: await load(image.thumbnailDataUrl, local?.thumbnailDataUrl),
      };
    });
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
    const [ownedRoots, sharedRoots] = await Promise.all([this.ownedFamilyRoots(), this.sharedFamilies()]);
    const candidates = [
      ...ownedRoots.map((item) => ({ item, owned: true })),
      ...sharedRoots.filter((item) => item.remoteItem?.id && item.remoteItem.parentReference?.driveId).map((item) => ({ item, owned: false })),
    ];
    const discovered = await mapWithConcurrency(candidates, 4, async (candidate): Promise<Family | null> => {
      const driveId = candidate.owned ? candidate.item.parentReference?.driveId : candidate.item.remoteItem?.parentReference?.driveId;
      const rootItemId = candidate.owned ? candidate.item.id : candidate.item.remoteItem?.id;
      if (!driveId || !rootItemId) return null;
      const placeholder: Family = { id: rootItemId, name: candidate.item.name ?? "Perheen reseptivihko", ownerAccountId: "", driveId, rootItemId, role: candidate.owned ? "owner" : "editor", members: [], deltaLink: null, lastSyncedAt: null };
      try {
        const stored = await this.getJsonContent<Family>(placeholder, "settings/family.json");
        const memberRole = stored.members.find((member) => member.email.toLocaleLowerCase() === username.toLocaleLowerCase())?.role;
        return { ...stored, driveId, rootItemId, role: candidate.owned ? "owner" : memberRole ?? "editor", deltaLink: null, lastSyncedAt: null };
      } catch {
        // Other shared OneDrive folders are expected and are not recipe families.
        return null;
      }
    });
    return [...new Map(discovered.filter((family): family is Family => !!family).map((family) => [family.id, family])).values()];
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
  async recipeItems(family: Family): Promise<DriveItem[]> { return (await this.children(family, "recipes")).filter((item) => recipeIdOf(item)); }
  async trashItems(family: Family): Promise<DriveItem[]> { return (await this.children(family, "trash")).filter((item) => recipeIdOf(item)); }
  async delta(family: Family): Promise<{ changes: DriveItem[]; deltaLink: string }> {
    let next = family.deltaLink ?? `/drives/${family.driveId}/items/${family.rootItemId}/delta?${deltaSelect}`; const changes: DriveItem[] = []; let deltaLink = family.deltaLink ?? "";
    do { const page = await this.graph.request<DeltaPage>(next); changes.push(...page.value); next = page["@odata.nextLink"] ?? ""; deltaLink = page["@odata.deltaLink"] ?? deltaLink; } while (next);
    return { changes, deltaLink };
  }

  /**
   * The change feed a sync runs on. With a stored delta link an unchanged vault costs a single
   * request that returns nothing, instead of listing every recipe and trash file each time.
   */
  async familyChanges(family: Family): Promise<FamilyChanges> {
    try {
      const { changes, deltaLink } = await this.delta(family);
      if (!deltaLink) throw new GraphError("OneDrive ei palauttanut muutoslinkkiä.", 0, null);
      const relevant = changes.filter((item) => !item.folder && recipeIdOf(item));
      return {
        recipes: relevant.filter((item) => parentFolder(item) === "recipes"),
        trash: relevant.filter((item) => parentFolder(item) === "trash"),
        deltaLink,
        fullResync: !family.deltaLink,
      };
    } catch (error) {
      // An expired or rejected delta link must not strand the user: fall back to a full listing
      // and let the next round start a fresh delta.
      if (family.deltaLink && error instanceof GraphError && (error.status === 410 || error.status === 400)) {
        return this.familyChanges({ ...family, deltaLink: null });
      }
      if (error instanceof GraphError && error.status !== 404) {
        const [recipes, trash] = await Promise.all([this.recipeItems(family), this.trashItems(family)]);
        return { recipes, trash, deltaLink: "", fullResync: true };
      }
      throw error;
    }
  }
}

export const oneDriveService = new OneDriveService();
