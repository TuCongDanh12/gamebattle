import type {
  BattleInputPayload,
  FighterMatchStats,
  SkillEffect,
  SkillHookType,
  SkillSlot,
  UserSlot,
  VfxKind,
} from "@arena/shared";

export interface ShieldLayer {
  amount: number;
  remaining: number;
}

export interface MarkState {
  stacks: number;
  remaining: number;
}

export interface DashState {
  vx: number;
  vy: number;
  remaining: number;
  damage: number;
  effects: SkillEffect[];
  slot: SkillSlot;
  castId: string;
  hasOnHit: boolean;
  hitFighter: boolean;
  hitSummons: Set<string>;
}

export interface FighterEntity {
  slot: UserSlot;
  name: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  elevation: number;
  facing: 1 | -1;
  grounded: boolean;
  jumpsRemaining: number;
  dropThroughTimer: number;
  attackAnimTimer: number;
  hurtAnimTimer: number;
  basicAttackCooldown: number;
  aimX: number;
  aimY: number;
  aimAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  moveSpeed: number;
  manaRegen: number;
  shields: ShieldLayer[];
  cooldowns: [number, number, number, number];
  passiveCooldown: number;
  lowHpArmed: boolean;
  empowerTimer: number;
  empowerBonusDamage: number;
  speedBoostTimer: number;
  speedBoostRatio: number;
  castTimer: number;
  castTotalTime: number;
  castSlot: SkillSlot | null;
  castId: string | null;
  castAimX: number;
  castAimY: number;
  stunTimer: number;
  overloadStunTimer: number;
  stunImmunityTimer: number;
  slowTimer: number;
  slowRatio: number;
  iframeTimer: number;
  stealthTimer: number;
  dash: DashState | null;
  dashTrail: { x: number; y: number }[];
  knockbackVx: number;
  knockbackVy: number;
  knockbackTimer: number;
  marks: Map<string, MarkState>;
  reducedCastIds: Set<string>;
  consecutiveSlowTicks: number;
  stats: FighterMatchStats & {
    hookTicks: number;
    totalHookMs: number;
  };
  input: BattleInputPayload;
  pendingCastSlot: SkillSlot | null;
  pendingJump: boolean;
  pendingBasicAttack: boolean;
  isDummy?: boolean;
  dummyRespawnTimer?: number;
  dummyDir?: 1 | -1;
}

export interface ProjectileEntity {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  slot: SkillSlot;
  castId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  angle: number;
  speed: number;
  radius: number;
  damage: number;
  color: string;
  age: number;
  maxDuration: number;
  homing: boolean;
  piercing: boolean;
  wallPass: boolean;
  splitCount: number;
  hasHooks: boolean;
  effects: SkillEffect[];
  hitTargets: Set<string>;
}

export interface AoeZoneEntity {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  slot: SkillSlot;
  castId: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  totalDamage: number;
  delay: number;
  elapsedDelay: number;
  duration: number;
  elapsedActive: number;
  isBurst: boolean;
  pulseInterval: number;
  pulseDamage: number;
  nextPulseAt: number;
  pulsesDone: number;
  totalPulses: number;
  effects: SkillEffect[];
  hasOnHit: boolean;
  firstHitTargets: Set<string>;
}

export interface TrapEntity {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  slot: SkillSlot;
  castId: string;
  x: number;
  y: number;
  radius: number;
  damage: number;
  color: string;
  age: number;
  maxDuration: number;
  effects: SkillEffect[];
  hasOnHit: boolean;
}

export interface SummonEntity {
  id: string;
  ownerSlot: UserSlot;
  skillName?: string;
  slot: SkillSlot;
  castId: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  age: number;
  maxDuration: number;
  attackCooldown: number;
  knockbackVx: number;
  knockbackVy: number;
  knockbackTimer: number;
  effects: SkillEffect[];
  hasOnHit: boolean;
}

export interface VfxEntity {
  id: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  age: number;
  duration: number;
  kind: VfxKind;
}

export interface SlashEntity {
  id: string;
  ownerSlot: UserSlot;
  x: number;
  y: number;
  facing: 1 | -1;
  radius: number;
  color: string;
  age: number;
  duration: number;
}

export interface FloatingTextEntity {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  duration: number;
}

export interface EngineWorldState {
  fighters: Record<UserSlot, FighterEntity>;
  projectiles: ProjectileEntity[];
  zones: AoeZoneEntity[];
  traps: TrapEntity[];
  summons: SummonEntity[];
  vfx: VfxEntity[];
  slashes?: SlashEntity[];
  floatingTexts?: FloatingTextEntity[];
  nextEntityId: number;
}

export interface CommandContext {
  hookType: SkillHookType;
  castId: string;
  projectile?: ProjectileEntity;
  isSummonTarget?: boolean;
}
