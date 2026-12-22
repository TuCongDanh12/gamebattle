export type UserSlot = "coder1" | "coder2";
export type ViewerRole = "FIGHTER" | "SPECTATOR";
export type MatchMode = "PVP" | "PRACTICE";
export type MatchWinner = UserSlot | "DRAW";
export type MatchEndReason = "KO" | "TIMEOUT" | "DISCONNECT";
export type SkillSlot = 0 | 1 | 2 | 3;

export type SkillType =
  | "PROJECTILE"
  | "AOE_ZONE"
  | "DASH"
  | "SHIELD"
  | "TRAP"
  | "SUMMON";

export type SkillEffect =
  | { type: "KNOCKBACK"; force: number }
  | { type: "LIFESTEAL"; ratio: number }
  | { type: "STUN"; duration: number }
  | { type: "SLOW"; ratio: number; duration: number };

export type PassiveTrigger =
  | "ON_HIT"
  | "ON_DAMAGED"
  | "ON_LOW_HP"
  | "ON_SKILL_CAST"
  | "PERIODIC";

export type PassiveAction =
  | { type: "HEAL"; amount: number }
  | { type: "SHIELD"; amount: number; duration: number }
  | { type: "MANA_RESTORE"; amount: number }
  | { type: "SPEED_BOOST"; ratio: number; duration: number }
  | { type: "BONUS_DAMAGE"; amount: number };

export interface SkillCost {
  readonly powerScore: number;
  readonly mana: number;
  readonly cooldown: number;
  readonly castTime: number;
}

export interface DerivedStats {
  readonly maxHp: number;
  readonly maxMana: number;
  readonly moveSpeed: number;
  readonly manaRegen: number;
}

export interface FighterStatsInput {
  hp: number;
  speed: number;
  manaRegen: number;
}

export interface PassiveSummary {
  name: string;
  trigger: PassiveTrigger;
  cooldown: number;
  action: PassiveAction;
}

export interface SkillSummaryBase {
  name: string;
  type: SkillType;
  color: string;
  effects: SkillEffect[];
  cost: SkillCost;
  hasOnCast: boolean;
  hasOnProjectileTick: boolean;
  hasOnHit: boolean;
}

export interface ProjectileSkillSummary extends SkillSummaryBase {
  type: "PROJECTILE";
  damage: number;
  speed: number;
  radius: number;
  maxDuration: number;
  homing: boolean;
  piercing: boolean;
  wallPass: boolean;
}

export interface AoeZoneSkillSummary extends SkillSummaryBase {
  type: "AOE_ZONE";
  damage: number;
  radius: number;
  delay: number;
  duration: number;
}

export interface DashSkillSummary extends SkillSummaryBase {
  type: "DASH";
  distance: number;
  iFrameDuration: number;
  damage: number;
}

export interface ShieldSkillSummary extends SkillSummaryBase {
  type: "SHIELD";
  absorb: number;
  duration: number;
  heal?: number;
  stealthDuration?: number;
}

export interface TrapSkillSummary extends SkillSummaryBase {
  type: "TRAP";
  damage: number;
  radius: number;
  maxActive: number;
  duration: number;
}

export interface SummonSkillSummary extends SkillSummaryBase {
  type: "SUMMON";
  damage: number;
  hp: number;
  speed: number;
  duration: number;
  maxActive: number;
}

export type SkillSummary =
  | ProjectileSkillSummary
  | AoeZoneSkillSummary
  | DashSkillSummary
  | ShieldSkillSummary
  | TrapSkillSummary
  | SummonSkillSummary;

export interface FighterCompiledSummary {
  name: string;
  color: string;
  stats: FighterStatsInput;
  derivedStats: DerivedStats;
  skills: [SkillSummary, SkillSummary, SkillSummary, SkillSummary];
  passive: PassiveSummary;
}

// ---------- REST API ----------
export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  userId: UserSlot;
  role: "FIGHTER";
}

export interface FighterMeResponse {
  activeId: string | null;
  code: string;
  verifiedSummary: FighterCompiledSummary | null;
  lastSavedAt: string | null;
}

export interface FighterRosterItem {
  id: string;
  displayName: string;
  hasValidFighter: boolean;
  verifiedSummary: FighterCompiledSummary | null;
  lastSavedAt: string | null;
}

export interface FighterListResponse {
  activeId: string | null;
  fighters: FighterRosterItem[];
}

export interface FighterDetailResponse {
  id: string;
  displayName: string;
  code: string;
  verifiedSummary: FighterCompiledSummary | null;
  lastSavedAt: string | null;
}

export interface FighterSaveResponseOk {
  ok: true;
  id: string;
  displayName: string;
  summary: FighterCompiledSummary;
  lastSavedAt: string;
}

export interface FighterSaveResponseError {
  ok: false;
  errors: string[];
}

export type FighterSaveResponse = FighterSaveResponseOk | FighterSaveResponseError;

// ---------- Socket.IO ----------
export interface PlayerLobbyState {
  online: boolean;
  hasValidFighter: boolean;
  isReady: boolean;
}

export interface LobbyStatusPayload {
  coder1: PlayerLobbyState;
  coder2: PlayerLobbyState;
  matchInProgress: boolean;
}

export interface BattleInputPayload {
  seq: number;
  moveX: -1 | 0 | 1;
  moveY: -1 | 0 | 1;
  aimX: number;
  aimY: number;
  castSlot: SkillSlot | null;
  jump?: boolean;
  basicAttack?: boolean;
}

export interface PublicSkillMeta {
  slot: SkillSlot;
  hotkey: string;
  name: string;
  type: SkillType;
  color: string;
  mana: number;
  cooldown: number;
  castTime: number;
}

export interface SelfFighterMeta {
  slot: UserSlot;
  name: string;
  color: string;
  skills: PublicSkillMeta[];
  passive: {
    name: string;
    trigger: PassiveTrigger;
    cooldown: number;
  };
}

export interface OpponentFighterMeta {
  slot: UserSlot;
  name: string;
  color: string;
}

export interface MatchStartPayload {
  matchId: string;
  mode: MatchMode;
  mySlot: UserSlot | "SPECTATOR";
  selfMeta: SelfFighterMeta | null;
  fighters: {
    coder1: OpponentFighterMeta;
    coder2: OpponentFighterMeta;
  };
  dummyMoving?: boolean;
}

export interface RenderMark {
  tag: string;
  stacks: number;
  remaining: number;
}

export interface RenderFighter {
  slot: UserSlot;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  elevation: number;
  grounded: boolean;
  animState: "idle" | "run" | "jump" | "fall" | "attack" | "hurt";
  aimAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  mana: number;
  maxMana: number;
  cooldowns: [number, number, number, number];
  passiveCooldown: number;
  castProgress: number; // 0 if not casting, else 0..1
  castSkillName: string | null;
  stunned: boolean;
  overloaded: boolean;
  stunImmune: boolean;
  slowed: boolean;
  iframe: boolean;
  stealth: boolean;
  empowered: boolean;
  dashing: boolean;
  dashTrail: { x: number; y: number }[];
  marks: RenderMark[];
  isDummy?: boolean;
}

export interface RenderProjectile {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  wallPass: boolean;
  piercing: boolean;
  homing: boolean;
}

export interface RenderZone {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  armed: boolean;
  progress: number; // delay progress 0..1 while arming, or remaining 0..1 while active
}

export interface RenderTrap {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  armed: boolean;
}

export interface RenderSummon {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  hp: number;
  maxHp: number;
}

export interface RenderVfx {
  id: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
  kind: "ring" | "burst" | "spark" | "hit";
}

export interface RenderCpuWarning {
  slot: UserSlot;
  message: string;
  untilTime: number;
}

export interface RenderSlash {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  x: number;
  y: number;
  facing: 1 | -1;
  radius: number;
  color: string;
  alpha: number;
}

export interface RenderFloatingText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
}

export interface RenderState {
  tick: number;
  serverTime: number;
  mode: MatchMode;
  timeRemaining: number;
  suddenDeathActive: boolean;
  zoneRadius: number;
  paused: boolean;
  dummyMoving?: boolean;
  fighters: {
    coder1: RenderFighter;
    coder2: RenderFighter;
  };
  projectiles: RenderProjectile[];
  zones: RenderZone[];
  traps: RenderTrap[];
  summons: RenderSummon[];
  vfx: RenderVfx[];
  slashes?: RenderSlash[];
  floatingTexts?: RenderFloatingText[];
  cpuWarning: RenderCpuWarning | null;
}

export interface MatchPausedPayload {
  disconnectedUser: UserSlot;
  waitSeconds: number;
}

export interface FighterMatchStats {
  damageDealt: number;
  damageBlocked: number;
  hitsLanded: number;
  cpuOverloads: number;
  avgHookMs: number;
}

export interface MatchEndPayload {
  winner: MatchWinner;
  reason: MatchEndReason;
  durationSec: number;
  stats: {
    coder1: FighterMatchStats;
    coder2: FighterMatchStats;
  };
  fullLoadouts: {
    coder1: FighterCompiledSummary;
    coder2: FighterCompiledSummary;
  };
  rematchReady: {
    coder1: boolean;
    coder2: boolean;
  };
}

// ---------- Worker Hook IPC ----------
export type SkillHookType = "onCast" | "onProjectileTick" | "onHit";

export type MarkConsumeEffect = "BONUS_DAMAGE" | "PULL" | "REDUCE_CD";
export type VfxKind = "ring" | "burst" | "spark" | "hit";

export interface VfxCommandInput {
  x: number;
  y: number;
  radius: number;
  color: string;
  duration: number;
  kind?: VfxKind;
}

export type SkillCommand =
  | { type: "steerTowards"; target: { x: number; y: number } }
  | { type: "steerAngle"; deltaRad: number }
  | { type: "split"; count: 2 | 3 }
  | { type: "addMark"; tag: string; durationSec: number }
  | { type: "consumeMark"; tag: string; effect: MarkConsumeEffect }
  | { type: "reduceCooldown"; slot: SkillSlot; sec: number }
  | { type: "spawnVfx"; vfx: VfxCommandInput };

export interface ArenaSnapshotFighter {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly elevation?: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly mana: number;
  readonly maxMana: number;
  readonly aimAngle: number;
  readonly stunned: boolean;
  readonly slowed: boolean;
  readonly marks: readonly { readonly tag: string; readonly stacks: number; readonly remaining: number }[];
  readonly cooldowns: readonly [number, number, number, number];
}

export interface ArenaSnapshotProjectile {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly angle: number;
  readonly speed: number;
  readonly radius: number;
  readonly age: number;
  readonly maxDuration: number;
  readonly splitCount: number;
}

export interface ArenaSnapshot {
  readonly timeRemaining: number;
  readonly zoneRadius: number;
  readonly self: ArenaSnapshotFighter;
  readonly enemy: ArenaSnapshotFighter;
  readonly projectile?: ArenaSnapshotProjectile;
  readonly pillars: readonly { readonly x: number; readonly y: number; readonly radius: number }[];
}

export interface HookInvocation {
  hookId: string;
  hookType: SkillHookType;
  slot: SkillSlot;
  tick: number;
  aim: { x: number; y: number };
  snapshot: ArenaSnapshot;
}

export interface HookBatchRequest {
  reqId: number;
  invocations: HookInvocation[];
}

export interface HookInvocationResult {
  hookId: string;
  commands: SkillCommand[];
  error?: string;
  timedOut?: boolean;
}

export interface HookBatchResponse {
  reqId: number;
  totalDurationMs: number;
  results: HookInvocationResult[];
}
