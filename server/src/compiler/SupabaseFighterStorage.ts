import crypto from "node:crypto";
import type { UserSlot } from "@arena/shared";
import {
  MAX_FIGHTERS_PER_CODER,
  getDefaultRosterTemplates,
  getStarterTemplate,
  type FighterRepository,
  type RosterEntryMeta,
  type RosterIndex,
  type StoredFighter,
} from "./fighterStorage.js";

interface FighterRow {
  slot: UserSlot;
  id: string;
  display_name: string;
  code: string;
  is_active: boolean;
  last_saved_at: string;
}

const SAFE_ID_RE = /^[a-z0-9_-]{1,32}$/;

export class SupabaseFighterStorage implements FighterRepository {
  private readonly restBase: string;
  private readonly slotLocks = new Map<UserSlot, Promise<unknown>>();
  private readonly fetchImpl: typeof fetch;

  constructor(
    supabaseUrl: string,
    private readonly serviceRoleKey: string,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.restBase = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/fighters`;
    this.fetchImpl = fetchImpl;
  }

  private assertSlot(slot: UserSlot): UserSlot {
    if (slot !== "coder1" && slot !== "coder2") {
      throw new Error(`Slot không hợp lệ: ${String(slot)}`);
    }
    return slot;
  }

  public sanitizeId(rawId: string): string {
    const id = rawId.trim().toLowerCase();
    if (!SAFE_ID_RE.test(id)) {
      throw new Error(`ID nhân vật không hợp lệ: ${rawId}`);
    }
    return id;
  }

  private withSlotLock<T>(slot: UserSlot, fn: () => Promise<T>): Promise<T> {
    const prev = this.slotLocks.get(slot) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.slotLocks.set(slot, next.catch(() => {}));
    return next;
  }

  private headers(prefer?: string): Record<string, string> {
    return {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    };
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await this.fetchImpl(url, init);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Supabase API lỗi ${res.status}: ${text.slice(0, 200)}`);
    }
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  private toStored(row: FighterRow): StoredFighter {
    return {
      id: row.id,
      displayName: row.display_name,
      code: row.code,
      lastSavedAt: row.last_saved_at,
    };
  }

  public async ensureInitialized(): Promise<void> {
    for (const slot of ["coder1", "coder2"] as const) {
      await this.withSlotLock(slot, async () => {
        const rows = await this.requestJson<Array<{ id: string }>>(
          `${this.restBase}?slot=eq.${slot}&select=id&limit=1`,
          { method: "GET", headers: this.headers() },
        );
        if (rows.length > 0) return;

        const defaults = getDefaultRosterTemplates(slot);
        const now = new Date().toISOString();
        const payload = defaults.map((d, idx) => ({
          slot,
          id: d.id,
          display_name: d.displayName,
          code: d.code,
          is_active: idx === 0,
          last_saved_at: new Date(Date.parse(now) + idx).toISOString(),
        }));
        await this.requestJson<void>(this.restBase, {
          method: "POST",
          headers: this.headers("resolution=ignore-duplicates,return=minimal"),
          body: JSON.stringify(payload),
        });
      });
    }
  }

  public async listFighters(slot: UserSlot): Promise<RosterIndex> {
    const s = this.assertSlot(slot);
    const rows = await this.requestJson<
      Array<{ id: string; display_name: string; is_active: boolean; last_saved_at: string }>
    >(
      `${this.restBase}?slot=eq.${s}&select=id,display_name,is_active,last_saved_at&order=last_saved_at.asc`,
      { method: "GET", headers: this.headers() },
    );
    const active = rows.find((r) => r.is_active) ?? rows[0] ?? null;
    return {
      activeId: active?.id ?? null,
      fighters: rows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        lastSavedAt: r.last_saved_at,
      })),
    };
  }

  public async loadFighter(slot: UserSlot, id: string): Promise<StoredFighter | null> {
    const s = this.assertSlot(slot);
    const safeId = this.sanitizeId(id);
    const rows = await this.requestJson<FighterRow[]>(
      `${this.restBase}?slot=eq.${s}&id=eq.${encodeURIComponent(safeId)}&select=*&limit=1`,
      { method: "GET", headers: this.headers() },
    );
    return rows[0] ? this.toStored(rows[0]) : null;
  }

  public async loadActive(slot: UserSlot): Promise<StoredFighter | null> {
    const s = this.assertSlot(slot);
    const rows = await this.requestJson<FighterRow[]>(
      `${this.restBase}?slot=eq.${s}&is_active=eq.true&select=*&limit=1`,
      { method: "GET", headers: this.headers() },
    );
    if (rows[0]) return this.toStored(rows[0]);
    const fallback = await this.requestJson<FighterRow[]>(
      `${this.restBase}?slot=eq.${s}&select=*&order=last_saved_at.asc&limit=1`,
      { method: "GET", headers: this.headers() },
    );
    return fallback[0] ? this.toStored(fallback[0]) : null;
  }

  public async createFighter(
    slot: UserSlot,
    displayName: string,
    code?: string,
  ): Promise<StoredFighter> {
    const s = this.assertSlot(slot);
    return this.withSlotLock(s, async () => {
      const existing = await this.listFighters(s);
      if (existing.fighters.length >= MAX_FIGHTERS_PER_CODER) {
        throw new Error(`Mỗi coder tối đa ${MAX_FIGHTERS_PER_CODER} nhân vật`);
      }
      const cleanName = displayName.trim().slice(0, 32) || `Nhân vật #${existing.fighters.length + 1}`;
      const id = `f_${crypto.randomBytes(4).toString("hex")}`;
      const source = code !== undefined ? code : getStarterTemplate(s);
      const now = new Date().toISOString();
      const row = {
        slot: s,
        id,
        display_name: cleanName,
        code: source,
        is_active: existing.activeId === null,
        last_saved_at: now,
      };
      await this.requestJson<void>(this.restBase, {
        method: "POST",
        headers: this.headers("return=minimal"),
        body: JSON.stringify(row),
      });
      return { id, displayName: cleanName, code: source, lastSavedAt: now };
    });
  }

  public async saveFighter(
    slot: UserSlot,
    id: string,
    code: string,
    displayName?: string,
  ): Promise<RosterEntryMeta> {
    const s = this.assertSlot(slot);
    return this.withSlotLock(s, async () => {
      const safeId = this.sanitizeId(id);
      const now = new Date().toISOString();
      const patch: Record<string, unknown> = {
        code,
        last_saved_at: now,
      };
      if (typeof displayName === "string" && displayName.trim().length > 0) {
        patch.display_name = displayName.trim().slice(0, 32);
      }
      const updated = await this.requestJson<FighterRow[]>(
        `${this.restBase}?slot=eq.${s}&id=eq.${encodeURIComponent(safeId)}`,
        {
          method: "PATCH",
          headers: this.headers("return=representation"),
          body: JSON.stringify(patch),
        },
      );
      if (!updated || updated.length === 0) {
        throw new Error("Không tìm thấy nhân vật");
      }
      return {
        id: updated[0].id,
        displayName: updated[0].display_name,
        lastSavedAt: updated[0].last_saved_at,
      };
    });
  }

  public async setActiveFighter(slot: UserSlot, id: string): Promise<boolean> {
    const s = this.assertSlot(slot);
    return this.withSlotLock(s, async () => {
      const safeId = this.sanitizeId(id);
      const target = await this.loadFighter(s, safeId);
      if (!target) return false;
      await this.requestJson<void>(`${this.restBase}?slot=eq.${s}&is_active=eq.true`, {
        method: "PATCH",
        headers: this.headers("return=minimal"),
        body: JSON.stringify({ is_active: false }),
      });
      await this.requestJson<void>(
        `${this.restBase}?slot=eq.${s}&id=eq.${encodeURIComponent(safeId)}`,
        {
          method: "PATCH",
          headers: this.headers("return=minimal"),
          body: JSON.stringify({ is_active: true }),
        },
      );
      return true;
    });
  }

  public async deleteFighter(
    slot: UserSlot,
    id: string,
  ): Promise<{ ok: boolean; activeId: string | null }> {
    const s = this.assertSlot(slot);
    return this.withSlotLock(s, async () => {
      const safeId = this.sanitizeId(id);
      const deleted = await this.requestJson<Array<{ id: string; is_active: boolean }>>(
        `${this.restBase}?slot=eq.${s}&id=eq.${encodeURIComponent(safeId)}&select=id,is_active`,
        { method: "DELETE", headers: this.headers("return=representation") },
      );
      if (!deleted || deleted.length === 0) {
        const cur = await this.listFighters(s);
        return { ok: false, activeId: cur.activeId };
      }
      const nextList = await this.listFighters(s);
      if (deleted[0].is_active && nextList.fighters.length > 0) {
        const nextId = nextList.fighters[0].id;
        await this.requestJson<void>(
          `${this.restBase}?slot=eq.${s}&id=eq.${encodeURIComponent(nextId)}`,
          {
            method: "PATCH",
            headers: this.headers("return=minimal"),
            body: JSON.stringify({ is_active: true }),
          },
        );
        return { ok: true, activeId: nextId };
      }
      return { ok: true, activeId: nextList.activeId };
    });
  }
}
