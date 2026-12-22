import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SupabaseFighterStorage } from "../src/compiler/SupabaseFighterStorage.js";

describe("SupabaseFighterStorage", () => {
  it("seeds 2 defaults per coder, isolates slots, creates, saves, selects, and deletes", async () => {
    const db = new Map<string, {
      slot: "coder1" | "coder2";
      id: string;
      display_name: string;
      code: string;
      is_active: boolean;
      last_saved_at: string;
    }>();

    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const slot = url.searchParams.get("slot")?.replace(/^eq\./, "");
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const isActiveParam = url.searchParams.get("is_active");

      const matching = () =>
        Array.from(db.values()).filter((r) => {
          if (slot && r.slot !== slot) return false;
          if (id && r.id !== id) return false;
          if (isActiveParam === "eq.true" && !r.is_active) return false;
          return true;
        });

      if (method === "GET") {
        let rows = matching().sort((a, b) => a.last_saved_at.localeCompare(b.last_saved_at));
        const limit = Number(url.searchParams.get("limit") ?? 0);
        if (limit > 0) rows = rows.slice(0, limit);
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (method === "POST") {
        const body = JSON.parse(String(init?.body ?? "null"));
        const arr = Array.isArray(body) ? body : [body];
        for (const item of arr) {
          const k = `${item.slot}:${item.id}`;
          if (!db.has(k)) db.set(k, item);
        }
        return new Response(null, { status: 201 });
      }
      if (method === "PATCH") {
        const patch = JSON.parse(String(init?.body ?? "{}"));
        const rows = matching();
        for (const r of rows) {
          Object.assign(r, patch);
        }
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (method === "DELETE") {
        const rows = matching();
        for (const r of rows) {
          db.delete(`${r.slot}:${r.id}`);
        }
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      return new Response("Unsupported", { status: 400 });
    };

    const store = new SupabaseFighterStorage("https://demo.supabase.co", "service-key", mockFetch);
    await store.ensureInitialized();

    const c1List = await store.listFighters("coder1");
    assert.equal(c1List.fighters.length, 2);
    assert.equal(c1List.activeId, "starter");

    const c2List = await store.listFighters("coder2");
    assert.equal(c2List.fighters.length, 2);

    const created = await store.createFighter("coder1", "Cloud Sniper", "// v1");
    assert.equal(created.displayName, "Cloud Sniper");

    await store.saveFighter("coder1", created.id, "// v2", "Cloud Sniper V2");
    const reloaded = await store.loadFighter("coder1", created.id);
    assert.equal(reloaded?.code, "// v2");
    assert.equal(reloaded?.displayName, "Cloud Sniper V2");

    assert.equal(await store.setActiveFighter("coder1", created.id), true);
    assert.equal((await store.loadActive("coder1"))?.id, created.id);

    // Deleting active reassigns activeId to another coder1 fighter
    const del = await store.deleteFighter("coder1", created.id);
    assert.equal(del.ok, true);
    assert.ok(del.activeId !== null && del.activeId !== created.id);

    // Path/ID validation still blocks invalid IDs
    assert.throws(() => store.sanitizeId("../coder2"));
  });
});
