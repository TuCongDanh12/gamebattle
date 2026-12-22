import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { UserSlot } from "@arena/shared";

export interface RosterEntryMeta {
  id: string;
  displayName: string;
  lastSavedAt: string | null;
}

export interface RosterIndex {
  activeId: string | null;
  fighters: RosterEntryMeta[];
}

export interface StoredFighter {
  id: string;
  displayName: string;
  code: string;
  lastSavedAt: string | null;
}

export interface FighterRepository {
  sanitizeId(rawId: string): string;
  ensureInitialized(): Promise<void>;
  listFighters(slot: UserSlot): Promise<RosterIndex>;
  loadFighter(slot: UserSlot, id: string): Promise<StoredFighter | null>;
  loadActive(slot: UserSlot): Promise<StoredFighter | null>;
  createFighter(slot: UserSlot, displayName: string, code?: string): Promise<StoredFighter>;
  saveFighter(slot: UserSlot, id: string, code: string, displayName?: string): Promise<RosterEntryMeta>;
  setActiveFighter(slot: UserSlot, id: string): Promise<boolean>;
  deleteFighter(slot: UserSlot, id: string): Promise<{ ok: boolean; activeId: string | null }>;
}

export const MAX_FIGHTERS_PER_CODER = 20;

const SAFE_ID_RE = /^[a-z0-9_-]{1,32}$/;

export function getStarterTemplate(slot: UserSlot): string {
  if (slot === "coder1") {
    return `import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu chuẩn Coder 1 (Pháp sư kiểm soát) — bạn có thể tự sửa hoặc tạo nhiều nhân vật mới!
const arcaneBolt = defineSkill({
  name: "Arcane Bolt",
  type: "PROJECTILE",
  color: "#38bdf8",
  damage: 24,
  speed: 620,
  radius: 10,
  maxDuration: 1.5,
  hooks: {
    onProjectileTick(ctx) {
      const p = ctx.snapshot.projectile;
      if (!p) return;
      // Sau 0.35s tự tách làm 3 tia nhỏ để phủ góc rộng
      if (p.age >= 0.35 && p.splitCount === 0) {
        ctx.cmd.split(3);
        ctx.cmd.spawnVfx({ x: p.x, y: p.y, radius: 24, color: "#38bdf8", duration: 0.2, kind: "ring" });
      } else {
        ctx.cmd.steerTowards(ctx.snapshot.enemy);
      }
    },
  },
});

const starfall = defineSkill({
  name: "Starfall",
  type: "AOE_ZONE",
  color: "#a78bfa",
  damage: 42,
  radius: 90,
  delay: 0.35,
  duration: 0.1,
  effects: [{ type: "SLOW", ratio: 0.3, duration: 1.6 }],
});

const phaseStep = defineSkill({
  name: "Phase Step",
  type: "DASH",
  color: "#22d3ee",
  distance: 185,
  iFrameDuration: 0.2,
  damage: 10,
});

const manaShield = defineSkill({
  name: "Mana Shield",
  type: "SHIELD",
  color: "#e2e8f0",
  absorb: 65,
  duration: 2.8,
});

export default defineFighter({
  name: "Arcane Weaver",
  color: "#38bdf8",
  stats: { hp: 35, speed: 35, manaRegen: 30 },
  skills: [arcaneBolt, starfall, phaseStep, manaShield],
  passive: {
    name: "Mana Flow",
    trigger: "PERIODIC",
    cooldown: 8,
    action: { type: "MANA_RESTORE", amount: 16 },
  },
});
`;
  }

  return `import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu chuẩn Coder 2 (Sát thủ dấu ấn) — bạn có thể tự sửa hoặc tạo nhiều nhân vật mới!
const markKnife = defineSkill({
  name: "Mark Knife",
  type: "PROJECTILE",
  color: "#fb7185",
  damage: 22,
  speed: 740,
  radius: 9,
  maxDuration: 1.2,
  hooks: {
    onHit(ctx) {
      ctx.cmd.addMark("hunt", 3.5);
      ctx.cmd.spawnVfx({ x: ctx.snapshot.enemy.x, y: ctx.snapshot.enemy.y, radius: 22, color: "#fb7185", duration: 0.22, kind: "hit" });
    },
  },
});

const crimsonDash = defineSkill({
  name: "Crimson Dash",
  type: "DASH",
  color: "#f43f5e",
  distance: 210,
  iFrameDuration: 0.18,
  damage: 22,
  hooks: {
    onHit(ctx) {
      ctx.cmd.consumeMark("hunt", "BONUS_DAMAGE");
      ctx.cmd.reduceCooldown(0, 1.0);
    },
  },
});

const shockTrap = defineSkill({
  name: "Shock Trap",
  type: "TRAP",
  color: "#fbbf24",
  damage: 34,
  radius: 45,
  maxActive: 2,
  duration: 12,
  effects: [{ type: "STUN", duration: 0.6 }],
});

const shadowBot = defineSkill({
  name: "Shadow Drone",
  type: "SUMMON",
  color: "#fb923c",
  damage: 11,
  hp: 45,
  speed: 180,
  duration: 8,
  maxActive: 1,
});

export default defineFighter({
  name: "Crimson Hunter",
  color: "#fb7185",
  stats: { hp: 38, speed: 40, manaRegen: 22 },
  skills: [markKnife, crimsonDash, shockTrap, shadowBot],
  passive: {
    name: "Edge Surge",
    trigger: "ON_SKILL_CAST",
    cooldown: 6,
    action: { type: "BONUS_DAMAGE", amount: 12 },
  },
});
`;
}

export function getDefaultRosterTemplates(slot: UserSlot): { id: string; displayName: string; code: string }[] {
  if (slot === "coder1") {
    return [
      {
        id: "starter",
        displayName: "Arcane Weaver",
        code: getStarterTemplate("coder1"),
      },
      {
        id: "iron-vanguard",
        displayName: "Iron Vanguard",
        code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu mặc định #2 Coder 1 (Đấu sĩ chống chịu)
const shieldLance = defineSkill({
  name: "Shield Lance",
  type: "PROJECTILE",
  color: "#60a5fa",
  damage: 28,
  speed: 580,
  radius: 13,
  maxDuration: 1.4,
  piercing: true,
  effects: [{ type: "KNOCKBACK", force: 210 }],
});

const quakeField = defineSkill({
  name: "Quake Field",
  type: "AOE_ZONE",
  color: "#f59e0b",
  damage: 44,
  radius: 105,
  delay: 0.35,
  duration: 1.0,
  effects: [{ type: "SLOW", ratio: 0.35, duration: 1.4 }],
});

const vanguardCharge = defineSkill({
  name: "Vanguard Charge",
  type: "DASH",
  color: "#34d399",
  distance: 185,
  iFrameDuration: 0.16,
  damage: 26,
  effects: [{ type: "STUN", duration: 0.5 }],
});

const titanWall = defineSkill({
  name: "Titan Wall",
  type: "SHIELD",
  color: "#e2e8f0",
  absorb: 95,
  duration: 3.5,
});

export default defineFighter({
  name: "Iron Vanguard",
  color: "#60a5fa",
  stats: { hp: 58, speed: 24, manaRegen: 18 },
  skills: [shieldLance, quakeField, vanguardCharge, titanWall],
  passive: {
    name: "Second Wind",
    trigger: "ON_LOW_HP",
    cooldown: 12,
    action: { type: "HEAL", amount: 30 },
  },
});
`,
      },
      {
        id: "blade-ronin",
        displayName: "Blade Ronin",
        code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Nhân vật cận chiến #3 của Coder 1 — Kiếm sĩ Blade Ronin
const flashCut = defineSkill({
  name: "Flash Cut",
  type: "DASH",
  color: "#06b6d4",
  distance: 225,
  iFrameDuration: 0.2,
  damage: 30,
  effects: [{ type: "LIFESTEAL", ratio: 0.25 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.addMark("bleed", 3.5);
      ctx.cmd.spawnVfx({ x: ctx.snapshot.enemy.x, y: ctx.snapshot.enemy.y, radius: 34, color: "#06b6d4", duration: 0.22, kind: "burst" });
    },
  },
});

const bladeStorm = defineSkill({
  name: "Blade Storm",
  type: "AOE_ZONE",
  color: "#38bdf8",
  damage: 52,
  radius: 105,
  delay: 0.35,
  duration: 0.6,
  effects: [{ type: "SLOW", ratio: 0.35, duration: 1.2 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.consumeMark("bleed", "BONUS_DAMAGE");
    },
  },
});

const windSlash = defineSkill({
  name: "Wind Slash",
  type: "PROJECTILE",
  color: "#e0f2fe",
  damage: 24,
  speed: 780,
  radius: 14,
  maxDuration: 0.9,
  piercing: true,
  effects: [{ type: "KNOCKBACK", force: 160 }],
});

const ironParry = defineSkill({
  name: "Iron Parry",
  type: "SHIELD",
  color: "#93c5fd",
  absorb: 85,
  duration: 2.2,
});

export default defineFighter({
  name: "Blade Ronin",
  color: "#06b6d4",
  stats: { hp: 46, speed: 36, manaRegen: 18 },
  skills: [flashCut, bladeStorm, windSlash, ironParry],
  passive: {
    name: "Keen Edge",
    trigger: "ON_HIT",
    cooldown: 4,
    action: { type: "BONUS_DAMAGE", amount: 10 },
  },
});
`,
      },
      {
        id: "sylph-mage",
        displayName: "Sylph Mage",
        code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Pháp sư gió & ảo ảnh Sylph Mage — lốc xoáy choáng, hồi máu, bẫy hoa choáng, tàng hình 3s
const tempestTornado = defineSkill({
  name: "Tempest Tornado",
  type: "PROJECTILE",
  color: "#34d399",
  damage: 24,
  speed: 520,
  radius: 18,
  maxDuration: 2.0,
  homing: true,
  effects: [
    { type: "STUN", duration: 0.75 },
    { type: "KNOCKBACK", force: 160 },
  ],
});

const verdantHeal = defineSkill({
  name: "Verdant Heal",
  type: "SHIELD",
  color: "#4ade80",
  absorb: 20,
  heal: 55,
  duration: 2.0,
});

const blossomTrap = defineSkill({
  name: "Blossom Trap",
  type: "TRAP",
  color: "#f472b6",
  damage: 28,
  radius: 52,
  maxActive: 2,
  duration: 15,
  effects: [{ type: "STUN", duration: 0.85 }],
});

const veilOfMist = defineSkill({
  name: "Veil of Mist",
  type: "SHIELD",
  color: "#a7f3d0",
  absorb: 25,
  duration: 3.0,
  stealthDuration: 3.0,
});

export default defineFighter({
  name: "Sylph Mage",
  color: "#34d399",
  stats: { hp: 36, speed: 30, manaRegen: 34 },
  skills: [tempestTornado, verdantHeal, blossomTrap, veilOfMist],
  passive: {
    name: "Nature Grace",
    trigger: "PERIODIC",
    cooldown: 8,
    action: { type: "MANA_RESTORE", amount: 15 },
  },
});
`,
      },
    ];
  }

  return [
    {
      id: "starter",
      displayName: "Crimson Hunter",
      code: getStarterTemplate("coder2"),
    },
    {
      id: "frost-tactician",
      displayName: "Frost Tactician",
      code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu mặc định #2 Coder 2 (Xạ thủ kiểm soát băng)
const frostNeedle = defineSkill({
  name: "Frost Needle",
  type: "PROJECTILE",
  color: "#a855f7",
  damage: 20,
  speed: 640,
  radius: 9,
  maxDuration: 1.6,
  homing: true,
  wallPass: true,
  effects: [{ type: "SLOW", ratio: 0.3, duration: 1.5 }],
});

const blizzardRing = defineSkill({
  name: "Blizzard Ring",
  type: "AOE_ZONE",
  color: "#818cf8",
  damage: 46,
  radius: 95,
  delay: 0.35,
  duration: 0.9,
  effects: [{ type: "STUN", duration: 0.55 }],
});

const iceTrap = defineSkill({
  name: "Ice Trap",
  type: "TRAP",
  color: "#22d3ee",
  damage: 32,
  radius: 48,
  maxActive: 2,
  duration: 14,
  effects: [{ type: "SLOW", ratio: 0.4, duration: 2.0 }],
});

const cryoBarrier = defineSkill({
  name: "Cryo Barrier",
  type: "SHIELD",
  color: "#cbd5e1",
  absorb: 72,
  duration: 3.0,
});

export default defineFighter({
  name: "Frost Tactician",
  color: "#a855f7",
  stats: { hp: 36, speed: 30, manaRegen: 34 },
  skills: [frostNeedle, blizzardRing, iceTrap, cryoBarrier],
  passive: {
    name: "Ice Ward",
    trigger: "ON_DAMAGED",
    cooldown: 9,
    action: { type: "SHIELD", amount: 30, duration: 2.5 },
  },
});
`,
    },
    {
      id: "thunder-monk",
      displayName: "Thunder Monk",
      code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Nhân vật cận chiến #3 của Coder 2 — Võ sĩ sét Thunder Monk
const thunderStep = defineSkill({
  name: "Thunder Step",
  type: "DASH",
  color: "#f59e0b",
  distance: 230,
  iFrameDuration: 0.16,
  damage: 28,
  effects: [{ type: "STUN", duration: 0.5 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.addMark("static", 3.5);
      ctx.cmd.spawnVfx({ x: ctx.snapshot.enemy.x, y: ctx.snapshot.enemy.y, radius: 36, color: "#fbbf24", duration: 0.22, kind: "ring" });
    },
  },
});

const palmQuake = defineSkill({
  name: "Palm Quake",
  type: "AOE_ZONE",
  color: "#fbbf24",
  damage: 54,
  radius: 100,
  delay: 0.35,
  duration: 0.1,
  effects: [{ type: "KNOCKBACK", force: 240 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.consumeMark("static", "BONUS_DAMAGE");
    },
  },
});

const lightningTrap = defineSkill({
  name: "Volt Seal",
  type: "TRAP",
  color: "#facc15",
  damage: 36,
  radius: 50,
  maxActive: 2,
  duration: 12,
  effects: [{ type: "STUN", duration: 0.6 }],
});

const chiBarrier = defineSkill({
  name: "Chi Barrier",
  type: "SHIELD",
  color: "#fde68a",
  absorb: 80,
  duration: 2.5,
});

export default defineFighter({
  name: "Thunder Monk",
  color: "#f59e0b",
  stats: { hp: 48, speed: 34, manaRegen: 18 },
  skills: [thunderStep, palmQuake, lightningTrap, chiBarrier],
  passive: {
    name: "Static Rush",
    trigger: "ON_SKILL_CAST",
    cooldown: 6,
    action: { type: "SPEED_BOOST", ratio: 0.25, duration: 2.0 },
  },
});
`,
    },
    {
      id: "sylph-mage",
      displayName: "Sylph Mage",
      code: `import { defineSkill, defineFighter } from "@arena/sdk";

// Pháp sư gió & ảo ảnh Sylph Mage — lốc xoáy choáng, hồi máu, bẫy hoa choáng, tàng hình 3s
const tempestTornado = defineSkill({
  name: "Tempest Tornado",
  type: "PROJECTILE",
  color: "#34d399",
  damage: 24,
  speed: 520,
  radius: 18,
  maxDuration: 2.0,
  homing: true,
  effects: [
    { type: "STUN", duration: 0.75 },
    { type: "KNOCKBACK", force: 160 },
  ],
});

const verdantHeal = defineSkill({
  name: "Verdant Heal",
  type: "SHIELD",
  color: "#4ade80",
  absorb: 20,
  heal: 55,
  duration: 2.0,
});

const blossomTrap = defineSkill({
  name: "Blossom Trap",
  type: "TRAP",
  color: "#f472b6",
  damage: 28,
  radius: 52,
  maxActive: 2,
  duration: 15,
  effects: [{ type: "STUN", duration: 0.85 }],
});

const veilOfMist = defineSkill({
  name: "Veil of Mist",
  type: "SHIELD",
  color: "#a7f3d0",
  absorb: 25,
  duration: 3.0,
  stealthDuration: 3.0,
});

export default defineFighter({
  name: "Sylph Mage",
  color: "#34d399",
  stats: { hp: 36, speed: 30, manaRegen: 34 },
  skills: [tempestTornado, verdantHeal, blossomTrap, veilOfMist],
  passive: {
    name: "Nature Grace",
    trigger: "PERIODIC",
    cooldown: 8,
    action: { type: "MANA_RESTORE", amount: 15 },
  },
});
`,
    },
  ];
}

export class FighterStorage implements FighterRepository {
  private readonly slotLocks = new Map<UserSlot, Promise<unknown>>();

  constructor(private readonly baseDir: string) {}

  private withSlotLock<T>(slot: UserSlot, fn: () => Promise<T>): Promise<T> {
    const prev = this.slotLocks.get(slot) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.slotLocks.set(slot, next.catch(() => {}));
    return next;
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

  private slotDir(slot: UserSlot): string {
    return path.join(this.baseDir, this.assertSlot(slot));
  }

  private indexPath(slot: UserSlot): string {
    return path.join(this.slotDir(slot), "index.json");
  }

  private fighterPath(slot: UserSlot, id: string): string {
    const safeId = this.sanitizeId(id);
    const resolved = path.resolve(this.slotDir(slot), `${safeId}.ts`);
    const root = path.resolve(this.slotDir(slot));
    if (!resolved.startsWith(root + path.sep)) {
      throw new Error("Path traversal blocked");
    }
    return resolved;
  }

  public async ensureInitialized(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    for (const slot of ["coder1", "coder2"] as const) {
      const dir = this.slotDir(slot);
      await fs.mkdir(dir, { recursive: true });
      const idxPath = this.indexPath(slot);
      try {
        await fs.access(idxPath);
      } catch {
        const defaults = getDefaultRosterTemplates(slot);
        const now = new Date().toISOString();
        for (const item of defaults) {
          await fs.writeFile(this.fighterPath(slot, item.id), item.code, "utf8");
        }
        const index: RosterIndex = {
          activeId: defaults[0].id,
          fighters: defaults.map((item) => ({
            id: item.id,
            displayName: item.displayName,
            lastSavedAt: now,
          })),
        };
        await fs.writeFile(idxPath, JSON.stringify(index, null, 2), "utf8");
      }
    }
  }

  private async readIndex(slot: UserSlot): Promise<RosterIndex> {
    const raw = await fs.readFile(this.indexPath(slot), "utf8");
    const parsed = JSON.parse(raw) as RosterIndex;
    return {
      activeId: parsed.activeId ?? null,
      fighters: Array.isArray(parsed.fighters) ? parsed.fighters : [],
    };
  }

  private async writeIndex(slot: UserSlot, index: RosterIndex): Promise<void> {
    const target = this.indexPath(slot);
    const tmp = `${target}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(index, null, 2), "utf8");
    await fs.rename(tmp, target);
  }

  public async listFighters(slot: UserSlot): Promise<RosterIndex> {
    return this.readIndex(slot);
  }

  public async loadFighter(slot: UserSlot, id: string): Promise<StoredFighter | null> {
    const safeId = this.sanitizeId(id);
    const index = await this.readIndex(slot);
    const meta = index.fighters.find((f) => f.id === safeId);
    if (!meta) return null;
    try {
      const code = await fs.readFile(this.fighterPath(slot, safeId), "utf8");
      return {
        id: meta.id,
        displayName: meta.displayName,
        code,
        lastSavedAt: meta.lastSavedAt,
      };
    } catch {
      return null;
    }
  }

  public async loadActive(slot: UserSlot): Promise<StoredFighter | null> {
    const index = await this.readIndex(slot);
    if (!index.activeId) return null;
    return this.loadFighter(slot, index.activeId);
  }

  public async createFighter(
    slot: UserSlot,
    displayName: string,
    code?: string,
  ): Promise<StoredFighter> {
    return this.withSlotLock(slot, async () => {
      const index = await this.readIndex(slot);
      if (index.fighters.length >= MAX_FIGHTERS_PER_CODER) {
        throw new Error(`Mỗi coder tối đa ${MAX_FIGHTERS_PER_CODER} nhân vật`);
      }
      const cleanName = displayName.trim().slice(0, 32) || `Nhân vật #${index.fighters.length + 1}`;
      const id = `f_${crypto.randomBytes(4).toString("hex")}`;
      const source = code !== undefined ? code : getStarterTemplate(slot);
      const now = new Date().toISOString();

      await fs.writeFile(this.fighterPath(slot, id), source, "utf8");
      index.fighters.push({ id, displayName: cleanName, lastSavedAt: now });
      if (!index.activeId) {
        index.activeId = id;
      }
      await this.writeIndex(slot, index);
      return { id, displayName: cleanName, code: source, lastSavedAt: now };
    });
  }

  public async saveFighter(
    slot: UserSlot,
    id: string,
    code: string,
    displayName?: string,
  ): Promise<RosterEntryMeta> {
    return this.withSlotLock(slot, async () => {
      const safeId = this.sanitizeId(id);
      const index = await this.readIndex(slot);
      const meta = index.fighters.find((f) => f.id === safeId);
      if (!meta) {
        throw new Error("Không tìm thấy nhân vật");
      }
      const now = new Date().toISOString();
      meta.lastSavedAt = now;
      if (typeof displayName === "string" && displayName.trim().length > 0) {
        meta.displayName = displayName.trim().slice(0, 32);
      }
      await fs.writeFile(this.fighterPath(slot, safeId), code, "utf8");
      await this.writeIndex(slot, index);
      return { ...meta };
    });
  }

  public async setActiveFighter(slot: UserSlot, id: string): Promise<boolean> {
    return this.withSlotLock(slot, async () => {
      const safeId = this.sanitizeId(id);
      const index = await this.readIndex(slot);
      if (!index.fighters.some((f) => f.id === safeId)) {
        return false;
      }
      index.activeId = safeId;
      await this.writeIndex(slot, index);
      return true;
    });
  }

  public async deleteFighter(slot: UserSlot, id: string): Promise<{ ok: boolean; activeId: string | null }> {
    return this.withSlotLock(slot, async () => {
      const safeId = this.sanitizeId(id);
      const index = await this.readIndex(slot);
      const pos = index.fighters.findIndex((f) => f.id === safeId);
      if (pos === -1) {
        return { ok: false, activeId: index.activeId };
      }
      index.fighters.splice(pos, 1);
      try {
        await fs.unlink(this.fighterPath(slot, safeId));
      } catch {
        // ignore missing file
      }
      if (index.activeId === safeId) {
        index.activeId = index.fighters[0]?.id ?? null;
      }
      await this.writeIndex(slot, index);
      return { ok: true, activeId: index.activeId };
    });
  }

  /**
   * Quét thư mục local của coder để tự động nhận các file .ts mới thêm bằng tay (không cần sửa index.json).
   */
  public async syncFromDisk(slot: UserSlot): Promise<RosterIndex> {
    return this.withSlotLock(slot, async () => {
      const dir = this.slotDir(slot);
      const files = await fs.readdir(dir);
      const index = await this.readIndex(slot);
      const known = new Set(index.fighters.map((f) => f.id));
      let changed = false;

      // Remove entries whose .ts file was deleted manually
      const existingIds = new Set<string>();
      for (const file of files) {
        if (!file.endsWith(".ts")) continue;
        const rawId = file.slice(0, -3).toLowerCase();
        if (!SAFE_ID_RE.test(rawId)) continue;
        existingIds.add(rawId);
        if (!known.has(rawId)) {
          index.fighters.push({
            id: rawId,
            displayName: rawId,
            lastSavedAt: new Date().toISOString(),
          });
          changed = true;
        }
      }

      const beforeLen = index.fighters.length;
      index.fighters = index.fighters.filter((f) => existingIds.has(f.id));
      if (index.fighters.length !== beforeLen) changed = true;

      if (!index.activeId || !existingIds.has(index.activeId)) {
        index.activeId = index.fighters[0]?.id ?? null;
        changed = true;
      }

      if (changed) {
        await this.writeIndex(slot, index);
      }
      return index;
    });
  }
}
