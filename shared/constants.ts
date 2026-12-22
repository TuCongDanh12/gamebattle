export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 720;
export const SIDE_VIEW_MODE = true;
export const GROUND_Y = 555;
export const STAGE_LEFT_X = 48;
export const STAGE_RIGHT_X = 1152;
export const FIGHTER_BODY_HEIGHT = 58;
export const FIGHTER_HALF_WIDTH = 20;

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const STATE_BROADCAST_HZ = 60;
export const STATE_BROADCAST_EVERY_TICKS = TICK_RATE / STATE_BROADCAST_HZ;

export const FIGHTER_RADIUS = 24;
export const MAX_MANA = 100;
export const CAST_MOVE_SPEED_MULTIPLIER = 0.5;

export interface PillarDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

// Legacy symbol kept empty for SDK snapshot compatibility in side-view mode
export const PILLARS: readonly PillarDef[] = Object.freeze([]);

export const SPAWNS = Object.freeze({
  coder1: Object.freeze({ x: 380, y: GROUND_Y }),
  coder2: Object.freeze({ x: 820, y: GROUND_Y }),
});

export const MATCH_DURATION_SEC = 180;
export const SUDDEN_DEATH_SEC = 30;
export const SUDDEN_DEATH_START_RADIUS = 700;
export const SUDDEN_DEATH_END_RADIUS = 120;
export const SUDDEN_DEATH_DPS = 8;
export const ARENA_CENTER = Object.freeze({ x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 });

export const DISCONNECT_PAUSE_SEC = 15;
export const COUNTDOWN_SEC = 3;

export const HOOK_SOFT_MS = 2.0;
export const HOOK_HARD_MS = 5.0;
export const HOOK_CONSECUTIVE_LIMIT = 5;
export const OVERLOAD_STUN_SEC = 2.0;
export const STUN_IMMUNITY_SEC = 2.0;
export const INIT_SANDBOX_TIMEOUT_MS = 50;

export const MAX_SOURCE_BYTES = 32_768;
export const MAX_ENTITIES_PER_FIGHTER = 12;
export const MAX_VFX = 30;

export const AOE_MAX_CAST_RANGE = 420;
export const AOE_PULSE_INTERVAL_SEC = 0.25;
export const AOE_BURST_THRESHOLD_SEC = 0.15;

export const DASH_DURATION_SEC = 0.15;

export const TRAP_MAX_PLACE_RANGE = 120;
export const TRAP_ARM_DELAY_SEC = 0.5;

export const SUMMON_RADIUS = 14;
export const SUMMON_ATTACK_RANGE = 36;
export const SUMMON_ATTACK_INTERVAL_SEC = 1.0;

export const HOMING_TURN_RATE = 0.04;
export const STEER_MAX_RAD = 0.12;
export const KNOCKBACK_DURATION_SEC = 0.2;

export const MARK_MAX_STACKS = 5;
export const MARK_MIN_DURATION_SEC = 0.2;
export const MARK_MAX_DURATION_SEC = 4.0;
export const MARK_BONUS_DAMAGE_PER_STACK = 5;
export const MARK_BONUS_DAMAGE_CAP = 25;
export const MARK_PULL_PER_STACK = 40;
export const MARK_PULL_CAP = 160;
export const MARK_REDUCE_CD_PER_STACK = 0.4;
export const MARK_REDUCE_CD_CAP = 1.6;

export const REDUCE_CD_CAP_SEC = 1.5;

export const LOW_HP_TRIGGER_RATIO = 0.35;
export const LOW_HP_REARM_RATIO = 0.4;
export const PASSIVE_EMPOWER_DURATION_SEC = 4.0;

export const DUMMY_MAX_HP = 500;
export const DUMMY_RESPAWN_SEC = 3.0;

export interface PlatformDef {
  readonly id: string;
  readonly x: number;
  readonly y: number; // top surface Y coordinate
  readonly w: number;
  readonly h: number;
  readonly elevation: 1 | 2 | 3;
  readonly hasTower?: boolean;
}

// 2D Side-View Platform Fighter Stage (Rivals of Aether inspired!)
export const PLATFORMS: readonly PlatformDef[] = Object.freeze([
  // Left stone tower (2 tiers)
  Object.freeze({ id: "lt1", x: 215, y: 440, w: 160, h: 24, elevation: 1, hasTower: true }),
  Object.freeze({ id: "lt2", x: 215, y: 315, w: 160, h: 24, elevation: 2, hasTower: true }),
  // Right stone tower (2 tiers)
  Object.freeze({ id: "rt1", x: 825, y: 440, w: 160, h: 24, elevation: 1, hasTower: true }),
  Object.freeze({ id: "rt2", x: 825, y: 315, w: 160, h: 24, elevation: 2, hasTower: true }),
  // Center elevated rune platform (+15% high ground bonus)
  Object.freeze({ id: "mid", x: 515, y: 375, w: 170, h: 24, elevation: 3 }),
]);

export const HEIGHT_PER_TIER = 120;
export const JUMP_GRAVITY = 1450;
export const JUMP_VELOCITY = 610;
export const DOUBLE_JUMP_VELOCITY = 540;
export const FAST_FALL_MULTIPLIER = 1.65;
export const STEP_UP_TOLERANCE = 10;
export const PROJECTILE_HEIGHT_HIT_TOLERANCE = 26;
export const HIGH_GROUND_DAMAGE_BONUS = 0.15;

export const BASIC_ATTACK_COOLDOWN_SEC = 0.34;
export const BASIC_ATTACK_MELEE_RANGE = 105;
export const BASIC_ATTACK_MELEE_DAMAGE = 14;
export const BASIC_ATTACK_RANGED_DAMAGE = 11;
export const BASIC_ATTACK_RANGED_SPEED = 800;
export const BASIC_ATTACK_RANGED_DURATION = 0.72;

export const SKILL_HOTKEYS: readonly string[] = Object.freeze(["Q", "W", "E", "R"]);

export const HARD_CAPS = Object.freeze({
  statMin: 0,
  statMax: 70,
  statBudget: 100,
  baseHp: 100,
  hpPerPoint: 4,
  baseSpeed: 200,
  speedPerPoint: 2.2,
  baseManaRegen: 6,
  manaRegenPerPoint: 0.25,
  nameMaxLen: 24,
  maxEffectsPerSkill: 2,
  projectile: Object.freeze({
    damage: [5, 55] as const,
    speed: [250, 900] as const,
    radius: [6, 22] as const,
    maxDuration: [0.4, 2.5] as const,
  }),
  aoe: Object.freeze({
    damage: [10, 75] as const,
    radius: [40, 140] as const,
    delay: [0.35, 1.5] as const,
    duration: [0.1, 2.0] as const,
  }),
  dash: Object.freeze({
    distance: [80, 260] as const,
    iFrameDuration: [0, 0.35] as const,
    damage: [0, 40] as const,
  }),
  shield: Object.freeze({
    absorb: [20, 110] as const,
    duration: [1.0, 5.0] as const,
    heal: [0, 90] as const,
    stealthDuration: [0, 3.5] as const,
  }),
  trap: Object.freeze({
    damage: [15, 70] as const,
    radius: [25, 70] as const,
    maxActive: [1, 3] as const,
    duration: [6, 20] as const,
  }),
  summon: Object.freeze({
    damage: [5, 22] as const,
    hp: [20, 90] as const,
    speed: [100, 240] as const,
    duration: [4, 12] as const,
    maxActive: [1, 2] as const,
  }),
  effects: Object.freeze({
    knockbackForce: [50, 350] as const,
    lifestealRatio: [0.05, 0.4] as const,
    stunDuration: [0.2, 1.0] as const,
    slowRatio: [0.1, 0.5] as const,
    slowDuration: [0.5, 3.0] as const,
  }),
  passive: Object.freeze({
    cooldown: [3, 25] as const,
    periodicMinCooldown: 5,
    healAmount: [5, 35] as const,
    shieldAmount: [10, 45] as const,
    shieldDuration: [1, 4] as const,
    manaAmount: [8, 30] as const,
    speedBoostRatio: [0.1, 0.35] as const,
    speedBoostDuration: [1, 3] as const,
    bonusDamageAmount: [5, 25] as const,
  }),
  vfx: Object.freeze({
    radiusMin: 5,
    radiusMax: 120,
    durationMin: 0.05,
    durationMax: 1.0,
  }),
});
