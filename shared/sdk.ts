import { HARD_CAPS, MAX_MANA, MAX_SOURCE_BYTES } from "./constants.js";
import type {
  ArenaSnapshot,
  DerivedStats,
  FighterCompiledSummary,
  FighterStatsInput,
  MarkConsumeEffect,
  PassiveAction,
  PassiveSummary,
  PassiveTrigger,
  SkillCost,
  SkillEffect,
  SkillSlot,
  SkillSummary,
  SkillType,
  VfxCommandInput,
} from "./protocol.js";

export interface SkillCommandAPI {
  steerTowards(target: { x: number; y: number }): void;
  steerAngle(deltaRad: number): void;
  split(count: 2 | 3): void;
  addMark(tag: string, durationSec: number): void;
  consumeMark(tag: string, effect: MarkConsumeEffect): void;
  reduceCooldown(slot: SkillSlot, sec: number): void;
  spawnVfx(vfx: VfxCommandInput): void;
}

export interface HookContext {
  readonly snapshot: ArenaSnapshot;
  readonly tick: number;
  readonly aim: { readonly x: number; readonly y: number };
  readonly cmd: SkillCommandAPI;
}

export interface SkillHooks {
  onCast?: (ctx: HookContext) => void;
  onProjectileTick?: (ctx: HookContext) => void;
  onHit?: (ctx: HookContext) => void;
}

interface SkillInputBase {
  name: string;
  color: string;
  effects?: SkillEffect[];
  hooks?: SkillHooks;
}

export interface ProjectileSkillInput extends SkillInputBase {
  type: "PROJECTILE";
  damage: number;
  speed: number;
  radius: number;
  maxDuration: number;
  homing?: boolean;
  piercing?: boolean;
  wallPass?: boolean;
}

export interface AoeZoneSkillInput extends SkillInputBase {
  type: "AOE_ZONE";
  damage: number;
  radius: number;
  delay: number;
  duration: number;
}

export interface DashSkillInput extends SkillInputBase {
  type: "DASH";
  distance: number;
  iFrameDuration: number;
  damage: number;
}

export interface ShieldSkillInput extends SkillInputBase {
  type: "SHIELD";
  absorb: number;
  duration: number;
  heal?: number;
  stealthDuration?: number;
}

export interface TrapSkillInput extends SkillInputBase {
  type: "TRAP";
  damage: number;
  radius: number;
  maxActive: number;
  duration: number;
}

export interface SummonSkillInput extends SkillInputBase {
  type: "SUMMON";
  damage: number;
  hp: number;
  speed: number;
  duration: number;
  maxActive: number;
}

export type SkillInput =
  | ProjectileSkillInput
  | AoeZoneSkillInput
  | DashSkillInput
  | ShieldSkillInput
  | TrapSkillInput
  | SummonSkillInput;

export interface PassiveInput {
  name: string;
  trigger: PassiveTrigger;
  cooldown: number;
  action: PassiveAction;
}

export interface FighterInput {
  name: string;
  color: string;
  stats: FighterStatsInput;
  skills: [VerifiedSkill, VerifiedSkill, VerifiedSkill, VerifiedSkill];
  passive: PassiveInput;
}

export interface VerifiedSkill {
  readonly name: string;
  readonly type: SkillType;
  readonly color: string;
  readonly cost: SkillCost;
  readonly summary: SkillSummary;
  readonly hooks: Readonly<SkillHooks>;
}

export interface VerifiedFighter {
  readonly name: string;
  readonly color: string;
  readonly summary: FighterCompiledSummary;
  readonly skills: readonly [VerifiedSkill, VerifiedSkill, VerifiedSkill, VerifiedSkill];
}

export interface AuditResult {
  ok: boolean;
  errors: string[];
}

const verifiedSkills = new WeakSet<object>();
const verifiedFighters = new WeakSet<object>();

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (!Object.isFrozen(obj)) {
    Object.freeze(obj);
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} phải là object hợp lệ`);
  }
  return value as Record<string, unknown>;
}

/**
 * Đọc duy nhất 1 lần từng thuộc tính từ object đầu vào,
 * đồng thời từ chối mọi accessor getter/setter để chống tấn công TOCTOU.
 */
function readOnce(obj: Record<string, unknown>, key: string, label: string): unknown {
  let cursor: object | null = obj;
  while (cursor !== null && cursor !== Object.prototype) {
    const desc = Object.getOwnPropertyDescriptor(cursor, key);
    if (desc) {
      if (typeof desc.get === "function" || typeof desc.set === "function") {
        throw new Error(`${label}.${key} không được dùng getter/setter (accessor)`);
      }
      return desc.value;
    }
    cursor = Object.getPrototypeOf(cursor);
  }
  return undefined;
}

function readString(obj: Record<string, unknown>, key: string, label: string, maxLen: number): string {
  const val = readOnce(obj, key, label);
  if (typeof val !== "string") {
    throw new Error(`${label}.${key} phải là chuỗi`);
  }
  const trimmed = val.trim();
  if (trimmed.length < 1 || trimmed.length > maxLen) {
    throw new Error(`${label}.${key} phải có độ dài từ 1 đến ${maxLen} ký tự`);
  }
  return trimmed;
}

function readColor(obj: Record<string, unknown>, key: string, label: string): string {
  const val = readOnce(obj, key, label);
  if (typeof val !== "string" || !HEX_COLOR_RE.test(val)) {
    throw new Error(`${label}.${key} phải có định dạng màu hex #RRGGBB`);
  }
  return val;
}

function readNumberRange(
  obj: Record<string, unknown>,
  key: string,
  label: string,
  range: readonly [number, number],
  integerOnly = false,
): number {
  const val = readOnce(obj, key, label);
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`${label}.${key} phải là số hữu hạn`);
  }
  if (integerOnly && !Number.isInteger(val)) {
    throw new Error(`${label}.${key} phải là số nguyên`);
  }
  if (val < range[0] || val > range[1]) {
    throw new Error(`${label}.${key} = ${val} vượt ngưỡng [${range[0]}, ${range[1]}]`);
  }
  return val;
}

function readOptionalBool(obj: Record<string, unknown>, key: string, label: string): boolean {
  const val = readOnce(obj, key, label);
  if (val === undefined) return false;
  if (typeof val !== "boolean") {
    throw new Error(`${label}.${key} phải là boolean`);
  }
  return val;
}

function readEffects(
  obj: Record<string, unknown>,
  label: string,
  allowsDamageEffects: boolean,
): SkillEffect[] {
  const raw = readOnce(obj, "effects", label);
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${label}.effects phải là mảng`);
  }
  if (raw.length > HARD_CAPS.maxEffectsPerSkill) {
    throw new Error(`${label}.effects tối đa ${HARD_CAPS.maxEffectsPerSkill} hiệu ứng / kỹ năng`);
  }
  const seen = new Set<string>();
  const result: SkillEffect[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = assertPlainObject(raw[i], `${label}.effects[${i}]`);
    const type = readOnce(item, "type", `${label}.effects[${i}]`);
    if (typeof type !== "string") {
      throw new Error(`${label}.effects[${i}].type không hợp lệ`);
    }
    if (seen.has(type)) {
      throw new Error(`${label}.effects bị trùng loại hiệu ứng "${type}"`);
    }
    seen.add(type);
    if (type === "KNOCKBACK") {
      if (!allowsDamageEffects) {
        throw new Error(`${label}: KNOCKBACK chỉ hợp lệ trên kỹ năng có va chạm/sát thương`);
      }
      result.push({
        type: "KNOCKBACK",
        force: readNumberRange(item, "force", `${label}.effects[${i}]`, HARD_CAPS.effects.knockbackForce),
      });
    } else if (type === "LIFESTEAL") {
      if (!allowsDamageEffects) {
        throw new Error(`${label}: LIFESTEAL chỉ hợp lệ trên kỹ năng gây sát thương (damage > 0)`);
      }
      result.push({
        type: "LIFESTEAL",
        ratio: readNumberRange(item, "ratio", `${label}.effects[${i}]`, HARD_CAPS.effects.lifestealRatio),
      });
    } else if (type === "STUN") {
      if (!allowsDamageEffects) {
        throw new Error(`${label}: STUN chỉ hợp lệ trên kỹ năng gây sát thương`);
      }
      result.push({
        type: "STUN",
        duration: readNumberRange(item, "duration", `${label}.effects[${i}]`, HARD_CAPS.effects.stunDuration),
      });
    } else if (type === "SLOW") {
      if (!allowsDamageEffects) {
        throw new Error(`${label}: SLOW chỉ hợp lệ trên kỹ năng gây sát thương`);
      }
      result.push({
        type: "SLOW",
        ratio: readNumberRange(item, "ratio", `${label}.effects[${i}]`, HARD_CAPS.effects.slowRatio),
        duration: readNumberRange(item, "duration", `${label}.effects[${i}]`, HARD_CAPS.effects.slowDuration),
      });
    } else {
      throw new Error(`${label}.effects[${i}].type "${type}" không được hỗ trợ`);
    }
  }
  return result;
}

function readHooks(obj: Record<string, unknown>, label: string): Readonly<SkillHooks> {
  const raw = readOnce(obj, "hooks", label);
  if (raw === undefined) {
    return Object.freeze({});
  }
  const hookObj = assertPlainObject(raw, `${label}.hooks`);
  const hooks: SkillHooks = {};
  for (const key of ["onCast", "onProjectileTick", "onHit"] as const) {
    const fn = readOnce(hookObj, key, `${label}.hooks`);
    if (fn !== undefined) {
      if (typeof fn !== "function") {
        throw new Error(`${label}.hooks.${key} phải là hàm`);
      }
      hooks[key] = fn as (ctx: HookContext) => void;
    }
  }
  return Object.freeze(hooks);
}

function computeEffectsPower(effects: SkillEffect[]): number {
  let sum = 0;
  for (const eff of effects) {
    if (eff.type === "KNOCKBACK") sum += eff.force * 0.04;
    else if (eff.type === "LIFESTEAL") sum += eff.ratio * 40;
    else if (eff.type === "STUN") sum += eff.duration * 34;
    else if (eff.type === "SLOW") sum += eff.ratio * eff.duration * 14;
  }
  return sum;
}

function computeCost(type: SkillType, basePower: number, effects: SkillEffect[], hooks: Readonly<SkillHooks>): SkillCost {
  const effectsPower = computeEffectsPower(effects);
  const hooksPower =
    (hooks.onCast ? 3 : 0) + (hooks.onProjectileTick ? 4 : 0) + (hooks.onHit ? 3 : 0);
  const powerScore = round1(Math.max(10, basePower + effectsPower + hooksPower));
  const mana = clamp(Math.round(8 + powerScore * 0.42), 8, 65);
  const cooldown = clamp(round1(1.2 + powerScore * 0.085), 1.0, 12.0);
  let castTime: number;
  if (type === "DASH" || type === "SHIELD") {
    castTime = 0; // Instant response for mobility & defense
  } else if (type === "PROJECTILE") {
    castTime = clamp(round2(0.03 + powerScore * 0.0012), 0.03, 0.14);
  } else if (type === "AOE_ZONE") {
    castTime = clamp(round2(0.04 + powerScore * 0.0014), 0.04, 0.16);
  } else {
    castTime = clamp(round2(0.04 + powerScore * 0.0012), 0.04, 0.14);
  }
  return Object.freeze({ powerScore, mana, cooldown, castTime });
}

export function defineSkill(input: SkillInput): VerifiedSkill {
  const obj = assertPlainObject(input, "skill");
  const name = readString(obj, "name", "skill", HARD_CAPS.nameMaxLen);
  const color = readColor(obj, "color", "skill");
  const type = readOnce(obj, "type", "skill");
  const hooks = readHooks(obj, `skill("${name}")`);
  const label = `skill("${name}")`;

  let summary: SkillSummary;
  if (type === "PROJECTILE") {
    const damage = readNumberRange(obj, "damage", label, HARD_CAPS.projectile.damage);
    const speed = readNumberRange(obj, "speed", label, HARD_CAPS.projectile.speed);
    const radius = readNumberRange(obj, "radius", label, HARD_CAPS.projectile.radius);
    const maxDuration = readNumberRange(obj, "maxDuration", label, HARD_CAPS.projectile.maxDuration);
    const homing = readOptionalBool(obj, "homing", label);
    const piercing = readOptionalBool(obj, "piercing", label);
    const wallPass = readOptionalBool(obj, "wallPass", label);
    const effects = readEffects(obj, label, damage > 0);
    const basePower =
      damage * 0.9 +
      (speed / 900) * 10 +
      (radius / 22) * 8 +
      maxDuration * 4 +
      (homing ? 12 : 0) +
      (piercing ? 10 : 0) +
      (wallPass ? 10 : 0);
    const cost = computeCost("PROJECTILE", basePower, effects, hooks);
    summary = {
      name,
      type: "PROJECTILE",
      color,
      damage,
      speed,
      radius,
      maxDuration,
      homing,
      piercing,
      wallPass,
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else if (type === "AOE_ZONE") {
    const damage = readNumberRange(obj, "damage", label, HARD_CAPS.aoe.damage);
    const radius = readNumberRange(obj, "radius", label, HARD_CAPS.aoe.radius);
    const delay = readNumberRange(obj, "delay", label, HARD_CAPS.aoe.delay);
    const duration = readNumberRange(obj, "duration", label, HARD_CAPS.aoe.duration);
    const effects = readEffects(obj, label, damage > 0);
    const basePower =
      damage * 0.85 +
      (radius / 140) * 20 -
      (delay - 0.35) * 10 +
      (duration <= 0.15 ? 6 : 0);
    const cost = computeCost("AOE_ZONE", basePower, effects, hooks);
    summary = {
      name,
      type: "AOE_ZONE",
      color,
      damage,
      radius,
      delay,
      duration,
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else if (type === "DASH") {
    const distance = readNumberRange(obj, "distance", label, HARD_CAPS.dash.distance);
    const iFrameDuration = readNumberRange(obj, "iFrameDuration", label, HARD_CAPS.dash.iFrameDuration);
    const damage = readNumberRange(obj, "damage", label, HARD_CAPS.dash.damage);
    const effects = readEffects(obj, label, damage > 0);
    const basePower = (distance / 260) * 20 + iFrameDuration * 65 + damage * 0.8;
    const cost = computeCost("DASH", basePower, effects, hooks);
    summary = {
      name,
      type: "DASH",
      color,
      distance,
      iFrameDuration,
      damage,
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else if (type === "SHIELD") {
    const absorb = readNumberRange(obj, "absorb", label, HARD_CAPS.shield.absorb);
    const duration = readNumberRange(obj, "duration", label, HARD_CAPS.shield.duration);
    const healRaw = readOnce(obj, "heal", label);
    const heal =
      healRaw === undefined
        ? 0
        : readNumberRange(obj, "heal", label, HARD_CAPS.shield.heal);
    const stealthRaw = readOnce(obj, "stealthDuration", label);
    const stealthDuration =
      stealthRaw === undefined
        ? 0
        : readNumberRange(obj, "stealthDuration", label, HARD_CAPS.shield.stealthDuration);
    const effects = readEffects(obj, label, false);
    const basePower = absorb * 0.5 + duration * 4 + heal * 0.7 + stealthDuration * 12;
    const cost = computeCost("SHIELD", basePower, effects, hooks);
    summary = {
      name,
      type: "SHIELD",
      color,
      absorb,
      duration,
      ...(heal > 0 ? { heal } : {}),
      ...(stealthDuration > 0 ? { stealthDuration } : {}),
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else if (type === "TRAP") {
    const damage = readNumberRange(obj, "damage", label, HARD_CAPS.trap.damage);
    const radius = readNumberRange(obj, "radius", label, HARD_CAPS.trap.radius);
    const maxActive = readNumberRange(obj, "maxActive", label, HARD_CAPS.trap.maxActive, true);
    const duration = readNumberRange(obj, "duration", label, HARD_CAPS.trap.duration);
    const effects = readEffects(obj, label, damage > 0);
    const basePower = damage * 0.7 + (radius / 70) * 10 + (maxActive - 1) * 10;
    const cost = computeCost("TRAP", basePower, effects, hooks);
    summary = {
      name,
      type: "TRAP",
      color,
      damage,
      radius,
      maxActive,
      duration,
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else if (type === "SUMMON") {
    const damage = readNumberRange(obj, "damage", label, HARD_CAPS.summon.damage);
    const hp = readNumberRange(obj, "hp", label, HARD_CAPS.summon.hp);
    const speed = readNumberRange(obj, "speed", label, HARD_CAPS.summon.speed);
    const duration = readNumberRange(obj, "duration", label, HARD_CAPS.summon.duration);
    const maxActive = readNumberRange(obj, "maxActive", label, HARD_CAPS.summon.maxActive, true);
    const effects = readEffects(obj, label, damage > 0);
    const basePower =
      damage * 1.4 + hp * 0.28 + (speed / 240) * 10 + duration * 1.5 + (maxActive - 1) * 14;
    const cost = computeCost("SUMMON", basePower, effects, hooks);
    summary = {
      name,
      type: "SUMMON",
      color,
      damage,
      hp,
      speed,
      duration,
      maxActive,
      effects,
      cost,
      hasOnCast: Boolean(hooks.onCast),
      hasOnProjectileTick: Boolean(hooks.onProjectileTick),
      hasOnHit: Boolean(hooks.onHit),
    };
  } else {
    throw new Error(`${label}.type "${String(type)}" không hợp lệ`);
  }

  deepFreeze(summary);
  const verified: VerifiedSkill = Object.freeze({
    name,
    type: summary.type,
    color,
    cost: summary.cost,
    summary,
    hooks,
  });
  verifiedSkills.add(verified);
  return verified;
}

export function isVerifiedSkill(value: unknown): value is VerifiedSkill {
  return typeof value === "object" && value !== null && verifiedSkills.has(value);
}

function readPassive(raw: unknown): PassiveSummary {
  const obj = assertPlainObject(raw, "passive");
  const name = readString(obj, "name", "passive", HARD_CAPS.nameMaxLen);
  const trigger = readOnce(obj, "trigger", "passive");
  const validTriggers: PassiveTrigger[] = [
    "ON_HIT",
    "ON_DAMAGED",
    "ON_LOW_HP",
    "ON_SKILL_CAST",
    "PERIODIC",
  ];
  if (typeof trigger !== "string" || !validTriggers.includes(trigger as PassiveTrigger)) {
    throw new Error(`passive.trigger "${String(trigger)}" không hợp lệ`);
  }
  const minCd =
    trigger === "PERIODIC" ? HARD_CAPS.passive.periodicMinCooldown : HARD_CAPS.passive.cooldown[0];
  const cooldown = readNumberRange(obj, "cooldown", "passive", [minCd, HARD_CAPS.passive.cooldown[1]]);
  const actionRaw = assertPlainObject(readOnce(obj, "action", "passive"), "passive.action");
  const actionType = readOnce(actionRaw, "type", "passive.action");

  let action: PassiveAction;
  if (actionType === "HEAL") {
    action = {
      type: "HEAL",
      amount: readNumberRange(actionRaw, "amount", "passive.action", HARD_CAPS.passive.healAmount),
    };
  } else if (actionType === "SHIELD") {
    action = {
      type: "SHIELD",
      amount: readNumberRange(actionRaw, "amount", "passive.action", HARD_CAPS.passive.shieldAmount),
      duration: readNumberRange(actionRaw, "duration", "passive.action", HARD_CAPS.passive.shieldDuration),
    };
  } else if (actionType === "MANA_RESTORE") {
    action = {
      type: "MANA_RESTORE",
      amount: readNumberRange(actionRaw, "amount", "passive.action", HARD_CAPS.passive.manaAmount),
    };
  } else if (actionType === "SPEED_BOOST") {
    action = {
      type: "SPEED_BOOST",
      ratio: readNumberRange(actionRaw, "ratio", "passive.action", HARD_CAPS.passive.speedBoostRatio),
      duration: readNumberRange(
        actionRaw,
        "duration",
        "passive.action",
        HARD_CAPS.passive.speedBoostDuration,
      ),
    };
  } else if (actionType === "BONUS_DAMAGE") {
    if (trigger !== "ON_HIT" && trigger !== "ON_SKILL_CAST") {
      throw new Error(
        `passive.action BONUS_DAMAGE chỉ hợp lệ với trigger ON_HIT hoặc ON_SKILL_CAST`,
      );
    }
    action = {
      type: "BONUS_DAMAGE",
      amount: readNumberRange(
        actionRaw,
        "amount",
        "passive.action",
        HARD_CAPS.passive.bonusDamageAmount,
      ),
    };
  } else {
    throw new Error(`passive.action.type "${String(actionType)}" không hợp lệ`);
  }

  return deepFreeze({
    name,
    trigger: trigger as PassiveTrigger,
    cooldown,
    action,
  });
}

export function defineFighter(input: FighterInput): VerifiedFighter {
  const obj = assertPlainObject(input, "fighter");
  const name = readString(obj, "name", "fighter", HARD_CAPS.nameMaxLen);
  const color = readColor(obj, "color", "fighter");

  const statsObj = assertPlainObject(readOnce(obj, "stats", "fighter"), "fighter.stats");
  const hp = readNumberRange(
    statsObj,
    "hp",
    "fighter.stats",
    [HARD_CAPS.statMin, HARD_CAPS.statMax],
    true,
  );
  const speed = readNumberRange(
    statsObj,
    "speed",
    "fighter.stats",
    [HARD_CAPS.statMin, HARD_CAPS.statMax],
    true,
  );
  const manaRegen = readNumberRange(
    statsObj,
    "manaRegen",
    "fighter.stats",
    [HARD_CAPS.statMin, HARD_CAPS.statMax],
    true,
  );
  const totalPts = hp + speed + manaRegen;
  if (totalPts > HARD_CAPS.statBudget) {
    throw new Error(`Tổng điểm chỉ số là ${totalPts}, vượt ngân sách ${HARD_CAPS.statBudget}`);
  }

  const rawSkills = readOnce(obj, "skills", "fighter");
  if (!Array.isArray(rawSkills) || rawSkills.length !== 4) {
    throw new Error("fighter.skills phải chứa đúng 4 kỹ năng");
  }
  const verifiedList: VerifiedSkill[] = [];
  for (let i = 0; i < 4; i++) {
    const sk = rawSkills[i];
    if (!isVerifiedSkill(sk)) {
      throw new Error(`fighter.skills[${i}] phải được tạo bằng defineSkill()`);
    }
    verifiedList.push(sk);
  }

  const passive = readPassive(readOnce(obj, "passive", "fighter"));
  const derivedStats: DerivedStats = Object.freeze({
    maxHp: HARD_CAPS.baseHp + hp * HARD_CAPS.hpPerPoint,
    maxMana: MAX_MANA,
    moveSpeed: round1(HARD_CAPS.baseSpeed + speed * HARD_CAPS.speedPerPoint),
    manaRegen: round2(HARD_CAPS.baseManaRegen + manaRegen * HARD_CAPS.manaRegenPerPoint),
  });

  const skillsTuple = Object.freeze(verifiedList) as unknown as readonly [
    VerifiedSkill,
    VerifiedSkill,
    VerifiedSkill,
    VerifiedSkill,
  ];
  const summary: FighterCompiledSummary = deepFreeze({
    name,
    color,
    stats: { hp, speed, manaRegen },
    derivedStats,
    skills: [
      verifiedList[0].summary,
      verifiedList[1].summary,
      verifiedList[2].summary,
      verifiedList[3].summary,
    ],
    passive,
  });

  const verified: VerifiedFighter = Object.freeze({
    name,
    color,
    summary,
    skills: skillsTuple,
  });
  verifiedFighters.add(verified);
  return verified;
}

export function isVerifiedFighter(value: unknown): value is VerifiedFighter {
  return typeof value === "object" && value !== null && verifiedFighters.has(value);
}

export function extractFighterSummary(fighter: VerifiedFighter): FighterCompiledSummary {
  if (!isVerifiedFighter(fighter)) {
    throw new Error("Đối tượng nhân vật không có chữ ký xác thực SDK");
  }
  return structuredClone(fighter.summary);
}

/**
 * Loại bỏ comment // và /* *\/ nhưng giữ nguyên string literals để quét tĩnh chính xác.
 */
function stripCommentsPreservingStrings(code: string): string {
  let out = "";
  let i = 0;
  const n = code.length;
  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];
    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && code[i] !== "\n") i++;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }
    // String literal
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const sc = code[i];
        out += sc;
        if (sc === "\\" && i + 1 < n) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (sc === quote) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const FORBIDDEN_PATTERNS: readonly { regex: RegExp; label: string }[] = [
  { regex: /\bwindow\b/, label: "window" },
  { regex: /\bdocument\b/, label: "document" },
  { regex: /\bglobalThis\b/, label: "globalThis" },
  { regex: /\bglobal\b/, label: "global" },
  { regex: /\bprocess\b/, label: "process" },
  { regex: /\brequire\b/, label: "require" },
  { regex: /\bmodule\b/, label: "module" },
  { regex: /\bexports\b/, label: "exports" },
  { regex: /\beval\b/, label: "eval" },
  { regex: /\bFunction\b/, label: "Function" },
  { regex: /\bAsyncFunction\b/, label: "AsyncFunction" },
  { regex: /\bGeneratorFunction\b/, label: "GeneratorFunction" },
  { regex: /\bProxy\b/, label: "Proxy" },
  { regex: /\bReflect\b/, label: "Reflect" },
  { regex: /\b__proto__\b/, label: "__proto__" },
  { regex: /\bprototype\b/, label: "prototype" },
  { regex: /\bgetPrototypeOf\b/, label: "getPrototypeOf" },
  { regex: /\bsetPrototypeOf\b/, label: "setPrototypeOf" },
  { regex: /\bgetOwnPropertyDescriptor\b/, label: "getOwnPropertyDescriptor" },
  { regex: /\bdefineProperty\b/, label: "defineProperty" },
  { regex: /\bconstructor\b/, label: "constructor" },
  { regex: /\bsetTimeout\b/, label: "setTimeout" },
  { regex: /\bsetInterval\b/, label: "setInterval" },
  { regex: /\bsetImmediate\b/, label: "setImmediate" },
  { regex: /\bqueueMicrotask\b/, label: "queueMicrotask" },
  { regex: /\bfetch\b/, label: "fetch" },
  { regex: /\bXMLHttpRequest\b/, label: "XMLHttpRequest" },
  { regex: /\bWebSocket\b/, label: "WebSocket" },
  { regex: /\bBuffer\b/, label: "Buffer" },
  { regex: /\bSharedArrayBuffer\b/, label: "SharedArrayBuffer" },
  { regex: /\bAtomics\b/, label: "Atomics" },
  { regex: /\bWebAssembly\b/, label: "WebAssembly" },
  { regex: /\bimportScripts\b/, label: "importScripts" },
  { regex: /\bchild_process\b/, label: "child_process" },
  { regex: /\bfs\b/, label: "fs" },
  { regex: /\bwhile\s*\(\s*true\s*\)/, label: "while(true)" },
  { regex: /\bfor\s*\(\s*;\s*;\s*\)/, label: "for(;;)" },
];

export function auditFighterSource(code: string, allowedImport = "@arena/sdk"): AuditResult {
  const errors: string[] = [];
  if (typeof code !== "string" || code.trim().length === 0) {
    return { ok: false, errors: ["Mã nguồn không được để trống"] };
  }
  const byteLen = new TextEncoder().encode(code).byteLength;
  if (byteLen > MAX_SOURCE_BYTES) {
    return {
      ok: false,
      errors: [`Mã nguồn vượt giới hạn ${MAX_SOURCE_BYTES} bytes (hiện tại: ${byteLen} bytes)`],
    };
  }

  const stripped = stripCommentsPreservingStrings(code);

  // Check static imports
  const importRegex = /\bimport\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(stripped)) !== null) {
    if (match[1] !== allowedImport) {
      errors.push(`Cấm import module "${match[1]}" (chỉ cho phép "${allowedImport}")`);
    }
  }

  // Block dynamic import()
  if (/\bimport\s*\(/.test(stripped)) {
    errors.push("Cấm sử dụng dynamic import()");
  }

  // Block re-export from
  if (/\bexport\s+[\s\S]*?\bfrom\s+["'][^"']+["']/.test(stripped)) {
    errors.push("Cấm re-export từ module khác");
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(stripped)) {
      errors.push(`Phát hiện từ khóa/API bị cấm: "${rule.label}"`);
    }
  }

  if (!/\bexport\s+default\b/.test(stripped)) {
    errors.push("Mã nguồn bắt buộc phải có `export default defineFighter(...)`");
  }

  return { ok: errors.length === 0, errors };
}
