import { describe, expect, it } from "vitest";
import type { Family } from "../types";
import type { GraphClient } from "./graphClient";
import { GraphError } from "./graphClient";
import { OneDriveService } from "./oneDrive";

const family: Family = { id: "f1", name: "Heidit", ownerAccountId: "o1", driveId: "d1", rootItemId: "root", role: "owner", members: [], deltaLink: null, lastSyncedAt: null };

describe("OneDrive-perhepalvelu", () => {
  it("muuntaa perheroolin oikeaksi OneDrive-kutsun rooliksi", async () => {
    const calls: Array<{ path: string; init: RequestInit }> = [];
    const graph = { request: async (path: string, init: RequestInit) => { calls.push({ path, init }); return {}; } } as unknown as GraphClient;
    const service = new OneDriveService(graph);
    await service.invite(family, "jasen@example.com", "viewer");
    expect(JSON.parse(String(calls[0].init.body)).roles).toEqual(["read"]);
    await service.invite(family, "muokkaaja@example.com", "editor");
    expect(JSON.parse(String(calls[1].init.body)).roles).toEqual(["write"]);
  });

  it("seuraa delta-sivut loppuun ja palauttaa uuden delta-linkin", async () => {
    let call = 0;
    const graph = { request: async () => ++call === 1 ? { value: [{ id: "1", name: "r1.json" }], "@odata.nextLink": "https://next" } : { value: [{ id: "2", name: "r2.json" }], "@odata.deltaLink": "https://delta" } } as unknown as GraphClient;
    const result = await new OneDriveService(graph).delta(family);
    expect(result.changes).toHaveLength(2); expect(result.deltaLink).toBe("https://delta");
  });

  it("löytää omistajan perheen uudella laitteella omasta OneDrivesta", async () => {
    const graph = { request: async (path: string) => {
      if (path.includes("Heidin%20Reseptivihko%20Perheet") && path.includes("children")) return { value: [{ id: "root", name: "Heidit", folder: {}, parentReference: { driveId: "drive-owner" } }] };
      if (path.includes("sharedWithMe")) return { value: [] };
      if (path.endsWith(":/settings/family.json")) return { id: "family-json", name: "family.json", eTag: "tag" };
      if (path.endsWith("/family-json/content")) return family;
      throw new Error(`Odottamaton pyyntö: ${path}`);
    } } as unknown as GraphClient;
    const result = await new OneDriveService(graph).discoverFamilies("heidi@example.com");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "f1", driveId: "drive-owner", rootItemId: "root", role: "owner" });
  });

  it("löytää jaetun perheen automaattisesti ja säilyttää jäsenen roolin", async () => {
    const sharedFamily: Family = { ...family, members: [{ id: "m1", email: "jasen@example.com", displayName: "Jäsen", role: "viewer" }] };
    const graph = { request: async (path: string) => {
      if (path.includes("Heidin%20Reseptivihko%20Perheet")) throw new GraphError("ei kansiota", 404, {});
      if (path.includes("sharedWithMe")) return { value: [{ id: "shared", name: "Heidit", remoteItem: { id: "root-shared", parentReference: { driveId: "drive-shared" } } }] };
      if (path.endsWith(":/settings/family.json")) return { id: "family-json", name: "family.json", eTag: "tag" };
      if (path.endsWith("/family-json/content")) return sharedFamily;
      throw new Error(`Odottamaton pyyntö: ${path}`);
    } } as unknown as GraphClient;
    const result = await new OneDriveService(graph).discoverFamilies("JASEN@example.com");
    expect(result[0]).toMatchObject({ driveId: "drive-shared", rootItemId: "root-shared", role: "viewer" });
  });
});
