import type { ConflictRecord, Database, Family, Recipe } from "../types";
import { createId } from "../data/defaultData";
import { GraphError } from "./graphClient";
import { mapWithConcurrency, oneDriveService, recipeIdOf, type DriveItem, type OneDriveService } from "./oneDrive";

export class SyncService {
  private auditedFamilies = new Set<string>();
  constructor(private drive: OneDriveService = oneDriveService) {}
  mergeConcurrentChanges(base: Database, synced: Database, latest: Database): Database {
    const baseQueueIds = new Set(base.syncQueue.map((operation) => operation.id));
    const concurrentOperations = latest.syncQueue.filter((operation) => !baseQueueIds.has(operation.id));
    const locallyChangedRecipeIds = new Set(
      concurrentOperations
        .filter((operation) => operation.entityType === "recipe" || operation.entityType === "trash")
        .map((operation) => operation.entityId),
    );
    const latestRecipes = new Map(latest.recipes.map((recipe) => [recipe.id, recipe]));
    const recipes = synced.recipes.map((recipe) => {
      const local = latestRecipes.get(recipe.id);
      if (!local) return recipe;
      if (locallyChangedRecipeIds.has(recipe.id)) return local;
      return local.lastViewedAt !== recipe.lastViewedAt ? { ...recipe, lastViewedAt: local.lastViewedAt } : recipe;
    });
    const recipeIds = new Set(recipes.map((recipe) => recipe.id));
    for (const recipe of latest.recipes) if (!recipeIds.has(recipe.id)) recipes.push(recipe);

    const syncedQueueIds = new Set(synced.syncQueue.map((operation) => operation.id));
    const syncQueue = [...synced.syncQueue, ...concurrentOperations.filter((operation) => !syncedQueueIds.has(operation.id))];
    const conflictIds = new Set(synced.conflicts.map((conflict) => conflict.id));
    const conflicts = [...synced.conflicts, ...latest.conflicts.filter((conflict) => !conflictIds.has(conflict.id))];

    return {
      ...latest,
      recipes,
      families: synced.families,
      activeFamilyId: synced.activeFamilyId,
      settings: { ...latest.settings, syncEnabled: synced.settings.syncEnabled },
      syncQueue,
      conflicts,
    };
  }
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
        else if (operation.entityType === "trash" && operation.action === "upsert") {
          const recipe = recipes.find((item) => item.id === operation.entityId);
          if (recipe) {
            await this.drive.putJson(family, `trash/${recipe.id}.json`, recipe);
            await this.drive.deletePath(family, `recipes/${recipe.id}.json`, recipe.sync.eTag);
            // Without this the deleted recipe stays "pending" forever and keeps asking to be pushed.
            recipes = recipes.map((value) => value.id === recipe.id ? { ...value, sync: { ...value.sync, status: "synced", lastSyncedAt: new Date().toISOString() } } : value);
          }
        }
        else if (operation.entityType === "trash" && operation.action === "delete") await this.drive.deletePath(family, `trash/${operation.entityId}.json`);
      } catch (error) {
        if (error instanceof GraphError && error.status === 412) { recipes = recipes.map((recipe) => recipe.id === operation.entityId ? { ...recipe, sync: { ...recipe.sync, status: "conflict" } } : recipe); }
        else remaining.push({ ...operation, attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : "Tuntematon synkronointivirhe" });
      }
    }
    return { ...database, recipes, conflicts, syncQueue: [...database.syncQueue.filter((item) => item.familyId !== family.id), ...remaining] };
  }
  queueLocalRecipes(database: Database, family: Family): Database {
    const alreadyQueued = new Set(database.syncQueue.filter((item) => item.familyId === family.id && item.entityType === "recipe").map((item) => item.entityId));
    const localRecipes = database.recipes.filter((recipe) => !recipe.deletedAt && (recipe.sync.status === "local" || recipe.sync.status === "pending") && !alreadyQueued.has(recipe.id));
    if (!localRecipes.length && database.settings.syncEnabled && database.activeFamilyId === family.id) return database;
    const queuedAt = new Date().toISOString();
    return {
      ...database,
      activeFamilyId: family.id,
      settings: { ...database.settings, syncEnabled: true },
      recipes: database.recipes.map((recipe) => localRecipes.some((local) => local.id === recipe.id) ? { ...recipe, sync: { ...recipe.sync, status: "pending" } } : recipe),
      syncQueue: [
        ...database.syncQueue,
        ...localRecipes.map((recipe) => ({ id: createId(), familyId: family.id, entityType: "recipe" as const, entityId: recipe.id, action: "upsert" as const, queuedAt, attempts: 0, lastError: null })),
      ],
    };
  }
  async pull(database: Database, family: Family, changes: DriveItem[]): Promise<Database> {
    const byId = new Map(database.recipes.map((recipe) => [recipe.id, recipe]));
    let recipes = [...database.recipes]; const conflicts = [...database.conflicts];
    for (const item of changes.filter((change) => change.deleted)) {
      const recipeId = recipeIdOf(item);
      if (recipeId && byId.has(recipeId)) recipes = recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, deletedAt: recipe.deletedAt ?? new Date().toISOString(), sync: { ...recipe.sync, status: "synced" } } : recipe);
    }

    // Only files whose eTag moved are worth a download, and those are fetched together.
    const stale = changes.filter((item) => {
      const recipeId = recipeIdOf(item);
      if (item.deleted || !recipeId) return false;
      const local = byId.get(recipeId);
      return !(local?.sync.status === "synced" && local.sync.eTag && local.sync.eTag === item.eTag);
    });
    const downloaded = await mapWithConcurrency(stale, 5, async (item) => ({
      recipeId: recipeIdOf(item)!,
      remote: await this.drive.getRecipeByItem(family, item, byId.get(recipeIdOf(item)!)?.images ?? []),
    }));

    for (const { recipeId, remote } of downloaded) {
      const local = byId.get(recipeId);
      if (local?.sync.status === "pending" || local?.sync.status === "conflict") {
        const conflict = this.detectConflict(local, remote, family.id);
        if (conflict && !conflicts.some((existing) => existing.familyId === family.id && existing.recipeId === recipeId)) conflicts.push(conflict);
        recipes = recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, sync: { ...recipe.sync, status: conflict ? "conflict" : recipe.sync.status } } : recipe);
        continue;
      }
      recipes = local ? recipes.map((recipe) => recipe.id === recipeId ? remote : recipe) : [remote, ...recipes];
    }
    return { ...database, recipes, conflicts };
  }
  async pullTrash(database: Database, family: Family, changes: DriveItem[]): Promise<Database> {
    const byId = new Map(database.recipes.map((recipe) => [recipe.id, recipe]));
    const pending = changes.filter((item) => {
      const recipeId = recipeIdOf(item);
      if (item.deleted || !recipeId) return false;
      const local = byId.get(recipeId);
      if (local && (local.sync.status === "pending" || local.sync.status === "conflict")) return false;
      return !(local?.deletedAt && local.sync.eTag && local.sync.eTag === item.eTag);
    });
    const downloaded = await mapWithConcurrency(pending, 5, (item) => this.drive.getRecipeByItem(family, item, byId.get(recipeIdOf(item)!)?.images ?? []));
    let recipes = [...database.recipes];
    for (const remote of downloaded) {
      const deleted = { ...remote, deletedAt: remote.deletedAt ?? new Date().toISOString(), sync: { ...remote.sync, status: "synced" as const } };
      recipes = byId.has(deleted.id)
        ? recipes.map((recipe) => recipe.id === deleted.id ? deleted : recipe)
        : [deleted, ...recipes];
    }
    return { ...database, recipes };
  }
  async synchronize(database: Database, family: Family): Promise<{ database: Database; changeCount: number; failures: string[] }> {
    let next = this.queueLocalRecipes(database, family);
    next = await this.flush(next, family);
    // Pushed changes come back in the same delta feed, so read it only after flushing.
    const changes = await this.drive.familyChanges(next.families.find((item) => item.id === family.id) ?? family);
    const failures = next.syncQueue
      .filter((operation) => operation.familyId === family.id && operation.lastError)
      .map((operation) => `${operation.entityId}: ${operation.lastError}`);
    const fullAudit = changes.fullResync || !this.auditedFamilies.has(family.id);
    const [recipeItems, trashItems] = fullAudit
      ? await Promise.all([this.drive.recipeItems(family), this.drive.trashItems(family)])
      : [changes.recipes, changes.trash];
    for (const item of recipeItems) {
      try { next = await this.pull(next, family, [item]); }
      catch (error) { failures.push(`${item.name ?? item.id}: ${error instanceof Error ? error.message : "lataus epäonnistui"}`); }
    }
    for (const item of trashItems) {
      try { next = await this.pullTrash(next, family, [item]); }
      catch (error) { failures.push(`${item.name ?? item.id}: ${error instanceof Error ? error.message : "roskakorilataus epäonnistui"}`); }
    }
    if (fullAudit) {
      const localIds = new Set(next.recipes.map((recipe) => recipe.id));
      for (const item of recipeItems) {
        const id = recipeIdOf(item);
        const label = item.name ?? item.id;
        if (id && !localIds.has(id) && !failures.some((failure) => failure.startsWith(`${label}:`))) failures.push(`${label}: resepti puuttuu paikallisesta tietokannasta tarkistuksen jälkeen`);
      }
    }
    const syncedAt = new Date().toISOString();
    if (!failures.length) this.auditedFamilies.add(family.id);
    next = {
      ...next,
      families: next.families.map((item) => item.id === family.id ? {
        ...item,
        deltaLink: failures.length ? item.deltaLink : changes.deltaLink || null,
        lastSyncedAt: failures.length ? item.lastSyncedAt : syncedAt,
      } : item),
    };
    return { database: next, changeCount: recipeItems.length + trashItems.length, failures };
  }
}

export const syncService = new SyncService();
