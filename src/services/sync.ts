import type { ConflictRecord, Database, Family, Recipe } from "../types";
import { createId } from "../data/defaultData";
import { GraphError } from "./graphClient";
import { oneDriveService, type DriveItem, type OneDriveService } from "./oneDrive";

export class SyncService {
  constructor(private drive: OneDriveService = oneDriveService) {}
  detectConflict(local: Recipe, remote: Recipe, familyId: string): ConflictRecord | null {
    if (local.sync.eTag && remote.sync.eTag && local.sync.eTag !== remote.sync.eTag && local.updatedAt !== remote.updatedAt) return { id: createId(), familyId, recipeId: local.id, localRecipe: local, remoteRecipe: remote, detectedAt: new Date().toISOString() };
    return null;
  }
  async flush(database: Database, family: Family): Promise<Database> {
    let recipes = [...database.recipes]; const remaining = []; const conflicts = [...database.conflicts];
    for (const operation of database.syncQueue.filter((item) => item.familyId === family.id)) {
      try {
        if (operation.entityType === "recipe" && operation.action === "upsert") {
          const recipe = recipes.find((item) => item.id === operation.entityId); if (!recipe) continue;
          const item = await this.drive.putRecipe(family, recipe); recipes = recipes.map((value) => value.id === recipe.id ? { ...value, sync: { ...value.sync, eTag: item.eTag ?? null, status: "synced", lastSyncedAt: new Date().toISOString() } } : value);
        } else if (operation.entityType === "recipe" && operation.action === "delete") await this.drive.deletePath(family, `recipes/${operation.entityId}.json`);
        else if (operation.entityType === "trash" && operation.action === "upsert") { const recipe = recipes.find((item) => item.id === operation.entityId); if (recipe) { await this.drive.putJson(family, `trash/${recipe.id}.json`, recipe); await this.drive.deletePath(family, `recipes/${recipe.id}.json`, recipe.sync.eTag); } }
      } catch (error) {
        if (error instanceof GraphError && error.status === 412) { recipes = recipes.map((recipe) => recipe.id === operation.entityId ? { ...recipe, sync: { ...recipe.sync, status: "conflict" } } : recipe); }
        else remaining.push({ ...operation, attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : "Tuntematon synkronointivirhe" });
      }
    }
    return { ...database, recipes, conflicts, syncQueue: [...database.syncQueue.filter((item) => item.familyId !== family.id), ...remaining] };
  }
  async pull(database: Database, family: Family, changes: DriveItem[]): Promise<Database> {
    let recipes = [...database.recipes]; const conflicts = [...database.conflicts];
    for (const item of changes.filter((change) => change.name.endsWith(".json") && change.parentReference?.path?.includes("/recipes"))) {
      const recipeId = item.name.replace(/\.json$/, ""); const local = recipes.find((recipe) => recipe.id === recipeId);
      if (item.deleted) { if (local) recipes = recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, deletedAt: recipe.deletedAt ?? new Date().toISOString(), sync: { ...recipe.sync, status: "synced" } } : recipe); continue; }
      const remote = await this.drive.getRecipeByItem(family, item);
      if (local?.sync.status === "pending") { const conflict = this.detectConflict(local, remote, family.id); if (conflict) { conflicts.push(conflict); recipes = recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, sync: { ...recipe.sync, status: "conflict" } } : recipe); continue; } }
      recipes = local ? recipes.map((recipe) => recipe.id === recipeId ? remote : recipe) : [remote, ...recipes];
    }
    return { ...database, recipes, conflicts };
  }
}

export const syncService = new SyncService();
