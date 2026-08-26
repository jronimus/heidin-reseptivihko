import { describe, expect, it } from "vitest";
import { createEmptyRecipe } from "../data/defaultData";
import { SyncService } from "./sync";
import { createDefaultDatabase } from "../data/defaultData";
import type { Family } from "../types";
import type { OneDriveService } from "./oneDrive";

const family: Family = { id: "f1", name: "Perhe", ownerAccountId: "o", driveId: "d", rootItemId: "r", role: "owner", members: [], deltaLink: null, lastSyncedAt: null };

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
    const result = await new SyncService(drive).flush(database, family);
    expect(result.syncQueue[0].attempts).toBe(1); expect(result.syncQueue[0].lastError).toBe("offline");
  });

  it("merkitsee roskakoriin siirretyn reseptin synkronoiduksi", async () => {
    const recipe = { ...createEmptyRecipe(), id: "r1", deletedAt: "2026-01-02", sync: { ...createEmptyRecipe().sync, status: "pending" as const } };
    const database = {
      ...createDefaultDatabase(),
      recipes: [recipe],
      syncQueue: [{ id: "q1", familyId: family.id, entityType: "trash" as const, entityId: recipe.id, action: "upsert" as const, queuedAt: "2026-01-02", attempts: 0, lastError: null }],
    };
    const drive = { putJson: async () => ({ id: "i", name: "r1.json" }), deletePath: async () => undefined } as unknown as OneDriveService;
    const result = await new SyncService(drive).flush(database, family);
    expect(result.syncQueue).toHaveLength(0);
    // Anything left non-synced keeps the automatic push loop awake forever.
    expect(result.recipes[0].sync.status).toBe("synced");
  });

  it("jonottaa ennen perhettä luodut paikalliset reseptit vain kerran", () => {
    const recipe = { ...createEmptyRecipe(), id: "local-1" };
    const database = { ...createDefaultDatabase(), recipes: [recipe], families: [family], activeFamilyId: family.id, settings: { ...createDefaultDatabase().settings, syncEnabled: true } };
    const service = new SyncService();
    const first = service.queueLocalRecipes(database, family);
    const second = service.queueLocalRecipes(first, family);
    expect(first.syncQueue).toHaveLength(1);
    expect(first.recipes[0].sync.status).toBe("pending");
    expect(second.syncQueue).toHaveLength(1);
  });

  it("lähettää vanhat paikalliset reseptit ja lukee ne toiselle laitteelle ilman delta-polun suodatusta", async () => {
    const remote = new Map<string, ReturnType<typeof createEmptyRecipe>>();
    const drive = {
      putRecipe: async (_family: Family, recipe: ReturnType<typeof createEmptyRecipe>) => {
        remote.set(recipe.id, structuredClone(recipe));
        return { id: recipe.id, name: `${recipe.id}.json`, eTag: `etag-${recipe.id}` };
      },
      familyChanges: async () => ({ recipes: [...remote.keys()].map((id) => ({ id, name: `${id}.json`, eTag: `etag-${id}` })), trash: [], deltaLink: "https://delta", fullResync: true }),
      recipeItems: async () => [...remote.keys()].map((id) => ({ id, name: `${id}.json`, eTag: `etag-${id}` })),
      trashItems: async () => [],
      getRecipeByItem: async (_family: Family, item: { id: string; eTag?: string }) => {
        const recipe = structuredClone(remote.get(item.id)!);
        return { ...recipe, sync: { ...recipe.sync, eTag: item.eTag ?? null, status: "synced" as const } };
      },
    } as unknown as OneDriveService;
    const service = new SyncService(drive);
    const localRecipes = ["r1", "r2", "r3"].map((id) => ({ ...createEmptyRecipe(), id, title: id }));
    const ownerDatabase = { ...createDefaultDatabase(), recipes: localRecipes, families: [family], activeFamilyId: family.id, settings: { ...createDefaultDatabase().settings, syncEnabled: true } };
    const uploaded = await service.synchronize(ownerDatabase, family);
    expect(remote.size).toBe(3);
    expect(uploaded.database.syncQueue).toHaveLength(0);
    const secondDevice = await service.synchronize({ ...createDefaultDatabase(), families: [family], activeFamilyId: family.id }, family);
    expect(secondDevice.database.recipes.map((recipe) => recipe.id).sort()).toEqual(["r1", "r2", "r3"]);
    expect(secondDevice.changeCount).toBe(3);
    expect(secondDevice.database.families[0].deltaLink).toBe("https://delta");
  });

  it("ohittaa nimettömät muutokset kaatumatta", async () => {
    const local = { ...createEmptyRecipe(), id: "r1", sync: { ...createEmptyRecipe().sync, eTag: "etag-1", status: "synced" as const } };
    const drive = { getRecipeByItem: async () => { throw new Error("ei pitäisi ladata"); } } as unknown as OneDriveService;
    const database = { ...createDefaultDatabase(), recipes: [local] };
    const result = await new SyncService(drive).pull(database, family, [{ id: "x", deleted: {} }, { id: "y" }]);
    expect(result.recipes[0].deletedAt).toBeNull();
  });

  it("ei lataa reseptiä uudelleen, kun eTag ei ole muuttunut", async () => {
    const local = { ...createEmptyRecipe(), id: "r1", sync: { ...createEmptyRecipe().sync, eTag: "etag-1", status: "synced" as const } };
    let downloads = 0;
    const drive = { getRecipeByItem: async () => { downloads += 1; return local; } } as unknown as OneDriveService;
    const database = { ...createDefaultDatabase(), recipes: [local] };
    await new SyncService(drive).pull(database, family, [{ id: "r1", name: "r1.json", eTag: "etag-1" }]);
    expect(downloads).toBe(0);
  });

  it("säilyttää synkronoinnin aikana tehdyn paikallisen muutoksen", () => {
    const original = { ...createEmptyRecipe(), id: "r1", title: "Vanha" };
    const remote = { ...original, title: "Pilvestä", sync: { ...original.sync, status: "synced" as const } };
    const localEdit = { ...original, title: "Kesken synkronoinnin", sync: { ...original.sync, status: "pending" as const } };
    const operation = { id: "q-new", familyId: family.id, entityType: "recipe" as const, entityId: original.id, action: "upsert" as const, queuedAt: "2026-01-01", attempts: 0, lastError: null };
    const base = { ...createDefaultDatabase(), recipes: [original], families: [family], activeFamilyId: family.id };
    const synced = { ...base, recipes: [remote], syncQueue: [] };
    const latest = { ...base, recipes: [localEdit], syncQueue: [operation] };

    const merged = new SyncService().mergeConcurrentChanges(base, synced, latest);
    expect(merged.recipes[0].title).toBe("Kesken synkronoinnin");
    expect(merged.syncQueue).toEqual([operation]);
  });

  it("ei ylikirjoita lähettämättä jäänyttä paikallista reseptiä pilviversiolla", async () => {
    const local = { ...createEmptyRecipe(), id: "r1", title: "Paikallinen", sync: { ...createEmptyRecipe().sync, eTag: "etag-1", status: "pending" as const } };
    const remote = { ...local, title: "Pilvessä", updatedAt: "2025-01-01", sync: { ...local.sync, eTag: "etag-1", status: "synced" as const } };
    const drive = { getRecipeByItem: async () => remote } as unknown as OneDriveService;
    const database = { ...createDefaultDatabase(), recipes: [local] };

    const result = await new SyncService(drive).pull(database, family, [{ id: local.id, name: `${local.id}.json`, eTag: "etag-1" }]);
    expect(result.recipes[0].title).toBe("Paikallinen");
    expect(result.recipes[0].sync.status).toBe("pending");
  });

  it("lataa muut reseptit vaikka yhden etätiedoston lukeminen epäonnistuu ja ilmoittaa vajaan tilan", async () => {
    const remoteRecipe = { ...createEmptyRecipe(), id: "ok", title: "Onnistuu", sync: { ...createEmptyRecipe().sync, status: "synced" as const } };
    const drive = {
      familyChanges: async () => ({ recipes: [], trash: [], deltaLink: "https://delta", fullResync: false }),
      recipeItems: async () => [{ id: "broken", name: "broken.json", eTag: "bad" }, { id: "ok", name: "ok.json", eTag: "good" }],
      trashItems: async () => [],
      getRecipeByItem: async (_family: Family, item: { id: string }) => {
        if (item.id === "broken") throw new Error("kuva puuttuu");
        return remoteRecipe;
      },
    } as unknown as OneDriveService;

    const result = await new SyncService(drive).synchronize({ ...createDefaultDatabase(), families: [family], activeFamilyId: family.id }, family);
    expect(result.database.recipes.map((recipe) => recipe.id)).toContain("ok");
    expect(result.failures).toEqual(["broken.json: kuva puuttuu"]);
    expect(result.database.families[0].lastSyncedAt).toBeNull();
  });
});
