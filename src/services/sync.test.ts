import { describe, expect, it } from "vitest";
import { createEmptyRecipe } from "../data/defaultData";
import { SyncService } from "./sync";
import { createDefaultDatabase } from "../data/defaultData";
import type { Family } from "../types";
import type { OneDriveService } from "./oneDrive";

describe("synkronoinnin ristiriidat", () => {
  it("tunnistaa eri eTagien yhtäaikaiset muutokset", () => {
    const local = { ...createEmptyRecipe(), updatedAt: "2026-01-02", sync: { ...createEmptyRecipe().sync, eTag: "a" } };
    const remote = { ...local, updatedAt: "2026-01-03", sync: { ...local.sync, eTag: "b" } };
    expect(new SyncService().detectConflict(local, remote, "family-1")?.recipeId).toBe(local.id);
  });

  it("ei luo ristiriitaa samasta eTagista", () => {
    const recipe = { ...createEmptyRecipe(), sync: { ...createEmptyRecipe().sync, eTag: "sama" } };
    expect(new SyncService().detectConflict(recipe, { ...recipe }, "family-1")).toBeNull();
  });

  it("säilyttää epäonnistuneen offline-toiminnon jonossa", async () => {
    const recipe = createEmptyRecipe(); const database = createDefaultDatabase();
    database.recipes = [recipe]; database.syncQueue = [{ id: "q1", familyId: "f1", entityType: "recipe", entityId: recipe.id, action: "upsert", queuedAt: "2026-01-01", attempts: 0, lastError: null }];
    const drive = { putRecipe: async () => { throw new Error("offline"); } } as unknown as OneDriveService;
    const family: Family = { id: "f1", name: "Perhe", ownerAccountId: "o", driveId: "d", rootItemId: "r", role: "owner", members: [], deltaLink: null, lastSyncedAt: null };
    const result = await new SyncService(drive).flush(database, family);
    expect(result.syncQueue[0].attempts).toBe(1); expect(result.syncQueue[0].lastError).toBe("offline");
  });
});
