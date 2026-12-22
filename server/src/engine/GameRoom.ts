import {
  AOE_BURST_THRESHOLD_SEC,
  AOE_MAX_CAST_RANGE,
  AOE_PULSE_INTERVAL_SEC,
  ARENA_CENTER,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BASIC_ATTACK_COOLDOWN_SEC,
  BASIC_ATTACK_MELEE_DAMAGE,
  BASIC_ATTACK_MELEE_RANGE,
  BASIC_ATTACK_RANGED_DAMAGE,
  BASIC_ATTACK_RANGED_DURATION,
  BASIC_ATTACK_RANGED_SPEED,
  DASH_DURATION_SEC,
  DT,
  DUMMY_MAX_HP,
  DUMMY_RESPAWN_SEC,
  FIGHTER_BODY_HEIGHT,
  FIGHTER_RADIUS,
  GROUND_Y,
  HIGH_GROUND_DAMAGE_BONUS,
  HOMING_TURN_RATE,
  HOOK_CONSECUTIVE_LIMIT,
  HOOK_HARD_MS,
  HOOK_SOFT_MS,
  KNOCKBACK_DURATION_SEC,
  LOW_HP_REARM_RATIO,
  LOW_HP_TRIGGER_RATIO,
  MATCH_DURATION_SEC,
  OVERLOAD_STUN_SEC,
  PASSIVE_EMPOWER_DURATION_SEC,
  PILLARS,
  SPAWNS,
  STATE_BROADCAST_EVERY_TICKS,
  STUN_IMMUNITY_SEC,
  SUDDEN_DEATH_DPS,
  SUDDEN_DEATH_END_RADIUS,
  SUDDEN_DEATH_SEC,
  SUDDEN_DEATH_START_RADIUS,
  SUMMON_ATTACK_INTERVAL_SEC,
  SUMMON_RADIUS,
  TICK_RATE,
  TRAP_ARM_DELAY_SEC,
  TRAP_MAX_PLACE_RANGE,
  type ArenaSnapshot,
  type ArenaSnapshotFighter,
  type BattleInputPayload,
  type FighterCompiledSummary,
  type HookBatchRequest,
  type HookInvocation,
  type MatchEndPayload,
  type MatchEndReason,
  type MatchMode,
  type MatchWinner,
  type RenderCpuWarning,
  type RenderFighter,
  type RenderState,
  type SkillEffect,
  type SkillSlot,
  type SkillSummary,
  type UserSlot,
} from "@arena/shared";
import { ArenaMap } from "./ArenaMap.js";
import { Physics } from "./Physics.js";
import { CommandProcessor } from "./CommandProcessor.js";
import type {
  EngineWorldState,
  FighterEntity,
  ProjectileEntity,
  SummonEntity,
} from "./types.js";
import type { BatchExecResult, SandboxInitResult } from "../compiler/SandboxRunner.js";

export interface RunnerLike {
  isReady(): boolean;
  runHookBatch(req: HookBatchRequest, deadlineMs: number): Promise<BatchExecResult>;
  respawn(): Promise<SandboxInitResult>;
  dispose(): Promise<void>;
}

export interface GameRoomOptions {
  matchId: string;
  mode: MatchMode;
  fighters: Record<UserSlot, FighterCompiledSummary>;
  runners: Partial<Record<UserSlot, RunnerLike>>;
  dummyMoving?: boolean;
  onState: (state: RenderState) => void;
  onEnd: (payload: MatchEndPayload) => void;
}

interface PendingHitEvent {
  owner: FighterEntity;
  target: FighterEntity;
  slot: SkillSlot;
  castId: string;
  damage: number;
  originX: number;
  originY: number;
  effects: SkillEffect[];
  hasOnHit: boolean;
  allowFullEffects: boolean;
  allowOnHitHook: boolean;
  sourceProj?: ProjectileEntity;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function otherSlot(slot: UserSlot): UserSlot {
  return slot === "coder1" ? "coder2" : "coder1";
}

function totalShield(f: FighterEntity): number {
  let sum = 0;
  for (const s of f.shields) sum += s.amount;
  return sum;
}

function makeFighterEntity(
  slot: UserSlot,
  summary: FighterCompiledSummary,
  isDummy = false,
): FighterEntity {
  const spawn = SPAWNS[slot];
  const maxHp = isDummy ? DUMMY_MAX_HP : summary.derivedStats.maxHp;
  return {
    slot,
    name: isDummy ? "Hình nộm (Dummy)" : summary.name,
    color: isDummy ? "#94a3b8" : summary.color,
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    z: 0,
    vz: 0,
    elevation: 0,
    facing: slot === "coder1" ? 1 : -1,
    grounded: true,
    jumpsRemaining: 2,
    dropThroughTimer: 0,
    attackAnimTimer: 0,
    hurtAnimTimer: 0,
    basicAttackCooldown: 0,
    aimX: slot === "coder1" ? SPAWNS.coder2.x : SPAWNS.coder1.x,
    aimY: spawn.y - FIGHTER_BODY_HEIGHT / 2,
    aimAngle: slot === "coder1" ? 0 : Math.PI,
    radius: FIGHTER_RADIUS,
    hp: maxHp,
    maxHp,
    mana: summary.derivedStats.maxMana,
    maxMana: summary.derivedStats.maxMana,
    moveSpeed: isDummy ? 160 : summary.derivedStats.moveSpeed,
    manaRegen: summary.derivedStats.manaRegen,
    shields: [],
    cooldowns: [0, 0, 0, 0],
    passiveCooldown: summary.passive.trigger === "PERIODIC" ? summary.passive.cooldown : 0,
    lowHpArmed: true,
    empowerTimer: 0,
    empowerBonusDamage: 0,
    speedBoostTimer: 0,
    speedBoostRatio: 0,
    castTimer: 0,
    castTotalTime: 0,
    castSlot: null,
    castId: null,
    castAimX: slot === "coder1" ? SPAWNS.coder2.x : SPAWNS.coder1.x,
    castAimY: spawn.y,
    stunTimer: 0,
    overloadStunTimer: 0,
    stunImmunityTimer: 0,
    slowTimer: 0,
    slowRatio: 0,
    iframeTimer: 0,
    stealthTimer: 0,
    dash: null,
    dashTrail: [],
    knockbackVx: 0,
    knockbackVy: 0,
    knockbackTimer: 0,
    marks: new Map(),
    reducedCastIds: new Set(),
    consecutiveSlowTicks: 0,
    stats: {
      damageDealt: 0,
      damageBlocked: 0,
      hitsLanded: 0,
      cpuOverloads: 0,
      avgHookMs: 0,
      hookTicks: 0,
      totalHookMs: 0,
    },
    input: {
      seq: 0,
      moveX: 0,
      moveY: 0,
      aimX: slot === "coder1" ? SPAWNS.coder2.x : SPAWNS.coder1.x,
      aimY: spawn.y,
      castSlot: null,
      jump: false,
    },
    pendingCastSlot: null,
    pendingJump: false,
    pendingBasicAttack: false,
    isDummy,
    dummyRespawnTimer: 0,
    dummyDir: 1,
  };
}

export class GameRoom {
  public readonly matchId: string;
  public readonly mode: MatchMode;
  private readonly summaries: Record<UserSlot, FighterCompiledSummary>;
  private readonly runners: Partial<Record<UserSlot, RunnerLike>>;
  private readonly onState: (state: RenderState) => void;
  private readonly onEnd: (payload: MatchEndPayload) => void;
  private readonly cp = new CommandProcessor();

  private readonly world: EngineWorldState;
  private tick = 0;
  private reqIdSeq = 1;
  private castSeq = 1;
  private timeRemaining = MATCH_DURATION_SEC;
  private elapsedMatchSec = 0;
  private paused = false;
  private ended = false;
  private isTicking = false;
  private dummyMoving: boolean;
  private cpuWarning: RenderCpuWarning | null = null;
  private loopTimer: NodeJS.Timeout | null = null;

  constructor(opts: GameRoomOptions) {
    this.matchId = opts.matchId;
    this.mode = opts.mode;
    this.summaries = opts.fighters;
    this.runners = opts.runners;
    this.onState = opts.onState;
    this.onEnd = opts.onEnd;
    this.dummyMoving = Boolean(opts.dummyMoving);

    this.world = {
      fighters: {
        coder1: makeFighterEntity("coder1", opts.fighters.coder1, false),
        coder2: makeFighterEntity("coder2", opts.fighters.coder2, opts.mode === "PRACTICE"),
      },
      projectiles: [],
      zones: [],
      traps: [],
      summons: [],
      vfx: [],
      slashes: [],
      floatingTexts: [],
      nextEntityId: 1,
    };
  }

  public getWorldForTest(): EngineWorldState {
    return this.world;
  }

  public setTimeRemainingForTest(sec: number): void {
    this.timeRemaining = sec;
  }

  public startLoop(): void {
    if (this.loopTimer || this.ended) return;
    this.loopTimer = setInterval(() => {
      if (this.ended || this.paused || this.isTicking) return;
      void this.stepTick(DT);
    }, Math.round(1000 / TICK_RATE));
  }

  public stopLoop(): void {
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  public pause(): void {
    this.paused = true;
  }

  public resume(): void {
    this.paused = false;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public isEnded(): boolean {
    return this.ended;
  }

  public setDummyMoving(moving: boolean): void {
    this.dummyMoving = moving;
  }

  public setInput(slot: UserSlot, raw: Partial<BattleInputPayload>): void {
    const f = this.world.fighters[slot];
    if (!f || f.isDummy) return;
    const moveX: -1 | 0 | 1 =
      raw.moveX === -1 || raw.moveX === 0 || raw.moveX === 1 ? raw.moveX : 0;
    const moveY: -1 | 0 | 1 =
      raw.moveY === -1 || raw.moveY === 0 || raw.moveY === 1 ? raw.moveY : 0;
    const aimX =
      typeof raw.aimX === "number" && Number.isFinite(raw.aimX)
        ? clamp(raw.aimX, 0, ARENA_WIDTH)
        : f.aimX;
    const aimY =
      typeof raw.aimY === "number" && Number.isFinite(raw.aimY)
        ? clamp(raw.aimY, 0, ARENA_HEIGHT)
        : f.aimY;
    const castSlot: SkillSlot | null =
      raw.castSlot === 0 || raw.castSlot === 1 || raw.castSlot === 2 || raw.castSlot === 3
        ? raw.castSlot
        : null;
    const seq = typeof raw.seq === "number" && Number.isFinite(raw.seq) ? raw.seq : f.input.seq;
    const jump = Boolean(raw.jump);
    const basicAttack = Boolean(raw.basicAttack);
    f.input = { seq, moveX, moveY, aimX, aimY, castSlot, jump, basicAttack };
    if (castSlot !== null) {
      f.pendingCastSlot = castSlot;
    }
    if (jump) {
      f.pendingJump = true;
    }
    if (basicAttack) {
      f.pendingBasicAttack = true;
    }
    f.aimX = aimX;
    f.aimY = aimY;
    const bodyY = f.y - FIGHTER_BODY_HEIGHT / 2;
    f.aimAngle = Math.atan2(aimY - bodyY, aimX - f.x);
  }

  public currentZoneRadius(): number {
    if (this.mode === "PRACTICE" || this.timeRemaining > SUDDEN_DEATH_SEC) {
      return SUDDEN_DEATH_START_RADIUS;
    }
    const progress = clamp(1 - this.timeRemaining / SUDDEN_DEATH_SEC, 0, 1);
    return (
      SUDDEN_DEATH_START_RADIUS +
      (SUDDEN_DEATH_END_RADIUS - SUDDEN_DEATH_START_RADIUS) * progress
    );
  }

  private snapshotFighter(f: FighterEntity): ArenaSnapshotFighter {
    const marks = Array.from(f.marks.entries()).map(([tag, st]) => ({
      tag,
      stacks: st.stacks,
      remaining: st.remaining,
    }));
    return {
      x: f.x,
      // Body center Y so hooks like steerTowards(ctx.snapshot.enemy) aim at chest instead of floor!
      y: f.y - FIGHTER_BODY_HEIGHT / 2,
      z: Math.round(f.z),
      elevation: f.elevation,
      hp: f.hp,
      maxHp: f.maxHp,
      shield: totalShield(f),
      mana: f.mana,
      maxMana: f.maxMana,
      aimAngle: f.aimAngle,
      stunned: f.stunTimer > 0 || f.overloadStunTimer > 0,
      slowed: f.slowTimer > 0,
      marks,
      cooldowns: [f.cooldowns[0], f.cooldowns[1], f.cooldowns[2], f.cooldowns[3]],
    };
  }

  private buildSnapshot(owner: FighterEntity, projectile?: ProjectileEntity): ArenaSnapshot {
    const enemy = this.world.fighters[otherSlot(owner.slot)];
    return {
      timeRemaining: this.timeRemaining,
      zoneRadius: this.currentZoneRadius(),
      self: this.snapshotFighter(owner),
      enemy: this.snapshotFighter(enemy),
      ...(projectile
        ? {
            projectile: {
              id: projectile.id,
              x: projectile.x,
              y: projectile.y,
              vx: projectile.vx,
              vy: projectile.vy,
              angle: projectile.angle,
              speed: projectile.speed,
              radius: projectile.radius,
              age: projectile.age,
              maxDuration: projectile.maxDuration,
              splitCount: projectile.splitCount,
            },
          }
        : {}),
      pillars: PILLARS.map((p) => ({ x: p.x, y: p.y, radius: p.radius })),
    };
  }

  private triggerCpuOverload(slot: UserSlot, reason: string): void {
    const f = this.world.fighters[slot];
    // CPU Overload ALWAYS applies even if stunImmunityTimer > 0
    f.overloadStunTimer = OVERLOAD_STUN_SEC;
    f.castTimer = 0;
    f.castTotalTime = 0;
    f.castSlot = null;
    f.castId = null;
    f.consecutiveSlowTicks = 0;
    f.stats.cpuOverloads += 1;
    this.cpuWarning = {
      slot,
      message: `${f.name} bị QUÁ TẢI CPU (${reason}) — Choáng ${OVERLOAD_STUN_SEC}s!`,
      untilTime: this.elapsedMatchSec + 2.8,
    };
  }

  private async runPhaseHooks(
    invocationsBySlot: Record<UserSlot, HookInvocation[]>,
    remainingBudgetMs: Record<UserSlot, number>,
    hookMeta: Map<string, { slot: UserSlot; hookType: "onCast" | "onProjectileTick" | "onHit"; castId: string; projectile?: ProjectileEntity }>,
    usedMsThisTick: Record<UserSlot, number>,
  ): Promise<Map<string, number>> {
    const bonusDamageByHookId = new Map<string, number>();
    const tasks: Promise<void>[] = [];

    for (const slot of ["coder1", "coder2"] as const) {
      const invs = invocationsBySlot[slot];
      const runner = this.runners[slot];
      if (!invs.length || !runner || !runner.isReady()) continue;
      const budget = Math.max(1, remainingBudgetMs[slot]);

      tasks.push(
        (async () => {
          const req: HookBatchRequest = { reqId: this.reqIdSeq++, invocations: invs };
          const exec = await runner.runHookBatch(req, budget);
          usedMsThisTick[slot] += exec.totalDurationMs;
          const owner = this.world.fighters[slot];
          const enemy = this.world.fighters[otherSlot(slot)];

          if (exec.timedOut) {
            this.triggerCpuOverload(slot, "Timeout > 5ms");
            void runner.respawn();
            return;
          }
          if (exec.runtimeError) {
            this.triggerCpuOverload(slot, "Lỗi thực thi Hook");
            return;
          }

          for (const res of exec.results) {
            const meta = hookMeta.get(res.hookId);
            if (!meta) continue;
            const applied = this.cp.applyCommands(
              this.world,
              owner,
              enemy,
              {
                hookType: meta.hookType,
                castId: meta.castId,
                projectile: meta.projectile,
              },
              res.commands,
            );
            if (applied.bonusDamage > 0) {
              bonusDamageByHookId.set(res.hookId, applied.bonusDamage);
            }
          }
        })(),
      );
    }

    await Promise.all(tasks);
    return bonusDamageByHookId;
  }

  private triggerPassive(f: FighterEntity, trigger: FighterCompiledSummary["passive"]["trigger"]): number {
    const passive = this.summaries[f.slot].passive;
    if (f.isDummy || f.hp <= 0 || passive.trigger !== trigger || f.passiveCooldown > 0) return 0;

    if (trigger === "ON_LOW_HP") {
      if (!f.lowHpArmed || f.hp / f.maxHp >= LOW_HP_TRIGGER_RATIO) return 0;
      f.lowHpArmed = false;
    }

    f.passiveCooldown = passive.cooldown;
    const action = passive.action;
    if (action.type === "HEAL") {
      f.hp = Math.min(f.maxHp, f.hp + action.amount);
      return 0;
    }
    if (action.type === "SHIELD") {
      f.shields.push({ amount: action.amount, remaining: action.duration });
      return 0;
    }
    if (action.type === "MANA_RESTORE") {
      f.mana = Math.min(f.maxMana, f.mana + action.amount);
      return 0;
    }
    if (action.type === "SPEED_BOOST") {
      f.speedBoostRatio = action.ratio;
      f.speedBoostTimer = Math.max(f.speedBoostTimer, action.duration);
      return 0;
    }
    if (action.type === "BONUS_DAMAGE") {
      if (trigger === "ON_HIT") {
        return action.amount;
      }
      if (trigger === "ON_SKILL_CAST") {
        f.empowerBonusDamage = action.amount;
        f.empowerTimer = PASSIVE_EMPOWER_DURATION_SEC;
        return 0;
      }
    }
    return 0;
  }

  private dealDamageToFighter(
    attacker: FighterEntity,
    target: FighterEntity,
    rawDamage: number,
    originX: number,
    originY: number,
    effects: SkillEffect[],
    applyControlEffects: boolean,
  ): number {
    if (target.iframeTimer > 0 || rawDamage <= 0) return 0;
    let remaining = rawDamage;
    let blocked = 0;

    for (let i = 0; i < target.shields.length && remaining > 0; i++) {
      const layer = target.shields[i];
      const absorbed = Math.min(layer.amount, remaining);
      layer.amount -= absorbed;
      remaining -= absorbed;
      blocked += absorbed;
    }
    target.shields = target.shields.filter((s) => s.amount > 0.01);
    target.stats.damageBlocked += blocked;

    const actualHpDmg = Math.min(target.hp, remaining);
    target.hp = Math.max(0, target.hp - actualHpDmg);
    attacker.stats.damageDealt += actualHpDmg + blocked;

    // Effects
    for (const eff of effects) {
      if (eff.type === "LIFESTEAL" && actualHpDmg > 0) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + actualHpDmg * eff.ratio);
      } else if (eff.type === "SLOW") {
        if (eff.ratio >= target.slowRatio || target.slowTimer <= 0) {
          target.slowRatio = eff.ratio;
        }
        target.slowTimer = Math.max(target.slowTimer, eff.duration);
      } else if (eff.type === "KNOCKBACK" && applyControlEffects) {
        const dx = target.x - originX;
        const dy = target.y - originY;
        const dist = Math.hypot(dx, dy) || 1;
        target.knockbackVx = (dx / dist) * eff.force * 2.2;
        target.knockbackVy = (dy / dist) * eff.force * 2.2;
        target.knockbackTimer = KNOCKBACK_DURATION_SEC;
      } else if (eff.type === "STUN" && applyControlEffects && target.stunImmunityTimer <= 0) {
        target.stunTimer = Math.max(target.stunTimer, eff.duration);
        target.castTimer = 0;
        target.castTotalTime = 0;
        target.castSlot = null;
        target.castId = null;
      }
    }

    if (actualHpDmg > 0) {
      target.hurtAnimTimer = 0.24;
      this.spawnFloatingText(
        target.x + (Math.random() - 0.5) * 20,
        target.y - FIGHTER_BODY_HEIGHT - 8,
        `-${Math.round(actualHpDmg)}`,
        rawDamage >= 30 ? "#fbbf24" : "#f8fafc",
      );
      this.triggerPassive(target, "ON_DAMAGED");
      if (target.hp / target.maxHp < LOW_HP_TRIGGER_RATIO) {
        this.triggerPassive(target, "ON_LOW_HP");
      }
    }
    return actualHpDmg + blocked;
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string): void {
    if (!this.world.floatingTexts) this.world.floatingTexts = [];
    this.world.floatingTexts.push({
      id: `ft_${this.world.nextEntityId++}`,
      x,
      y,
      text,
      color,
      age: 0,
      duration: 0.65,
    });
    if (this.world.floatingTexts.length > 24) {
      this.world.floatingTexts.shift();
    }
  }

  private isMeleeFighter(f: FighterEntity): boolean {
    const n = f.name.toLowerCase();
    return (
      n.includes("ronin") ||
      n.includes("blade") ||
      n.includes("vanguard") ||
      n.includes("iron") ||
      n.includes("crimson") ||
      n.includes("hunter") ||
      n.includes("monk") ||
      n.includes("thunder") ||
      n.includes("knight") ||
      n.includes("warrior") ||
      n.includes("striker")
    );
  }

  private performBasicAttack(f: FighterEntity): void {
    f.basicAttackCooldown = BASIC_ATTACK_COOLDOWN_SEC;
    f.attackAnimTimer = 0.24;
    const enemy = this.world.fighters[otherSlot(f.slot)];
    const bodyY = f.y - FIGHTER_BODY_HEIGHT / 2;

    if (this.isMeleeFighter(f)) {
      if (!this.world.slashes) this.world.slashes = [];
      this.world.slashes.push({
        id: `sl_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        x: f.x + f.facing * 24,
        y: bodyY,
        facing: f.facing,
        radius: 68,
        color: f.color,
        age: 0,
        duration: 0.19,
      });

      const reachX = f.x + f.facing * (BASIC_ATTACK_MELEE_RANGE * 0.55);
      const eBodyY = enemy.y - FIGHTER_BODY_HEIGHT / 2;
      if (
        Physics.circlesOverlap(
          reachX,
          bodyY,
          BASIC_ATTACK_MELEE_RANGE * 0.55,
          enemy.x,
          eBodyY,
          FIGHTER_BODY_HEIGHT / 2,
        )
      ) {
        const dmg = this.dealDamageToFighter(
          f,
          enemy,
          BASIC_ATTACK_MELEE_DAMAGE,
          f.x,
          bodyY,
          [{ type: "KNOCKBACK", force: 115 }],
          true,
        );
        if (dmg > 0) f.stats.hitsLanded += 1;
      }

      for (const s of this.world.summons) {
        if (s.ownerSlot === f.slot) continue;
        if (Physics.circlesOverlap(reachX, bodyY, BASIC_ATTACK_MELEE_RANGE * 0.55, s.x, s.y, s.radius)) {
          this.dealDamageToSummon(f, s, BASIC_ATTACK_MELEE_DAMAGE, f.x, bodyY, [{ type: "KNOCKBACK", force: 115 }]);
        }
      }
    } else {
      // Ranged basic attack: fast zero-mana energy bolt straight along facing
      this.world.projectiles.push({
        id: `ba_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        slot: 0,
        castId: `ba_${this.castSeq++}`,
        x: f.x + f.facing * (f.radius + 10),
        y: bodyY,
        z: f.elevation,
        vx: f.facing * BASIC_ATTACK_RANGED_SPEED,
        vy: 0,
        angle: f.facing === 1 ? 0 : Math.PI,
        speed: BASIC_ATTACK_RANGED_SPEED,
        radius: 8,
        damage: BASIC_ATTACK_RANGED_DAMAGE,
        color: f.color,
        age: 0,
        maxDuration: BASIC_ATTACK_RANGED_DURATION,
        homing: false,
        piercing: false,
        wallPass: false,
        splitCount: 1,
        hasHooks: false,
        effects: [],
        hitTargets: new Set(),
      });
    }
  }

  private dealDamageToSummon(
    attacker: FighterEntity,
    summon: SummonEntity,
    rawDamage: number,
    originX: number,
    originY: number,
    effects: SkillEffect[],
  ): void {
    const actual = Math.min(summon.hp, rawDamage);
    summon.hp -= actual;
    attacker.stats.damageDealt += actual;
    for (const eff of effects) {
      if (eff.type === "LIFESTEAL" && actual > 0) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + actual * eff.ratio);
      } else if (eff.type === "KNOCKBACK") {
        const dx = summon.x - originX;
        const dy = summon.y - originY;
        const dist = Math.hypot(dx, dy) || 1;
        summon.knockbackVx = (dx / dist) * eff.force * 2.2;
        summon.knockbackVy = (dy / dist) * eff.force * 2.2;
        summon.knockbackTimer = KNOCKBACK_DURATION_SEC;
      }
    }
  }

  private spawnSkillEntity(f: FighterEntity, slot: SkillSlot, castId: string, aimX: number, aimY: number): void {
    const skill: SkillSummary = this.summaries[f.slot].skills[slot];
    const bodyY = f.y - FIGHTER_BODY_HEIGHT / 2;
    const angle = Math.atan2(aimY - bodyY, aimX - f.x);
    f.facing = Math.cos(angle) >= 0 ? 1 : -1;
    f.attackAnimTimer = 0.28;

    if (skill.type === "PROJECTILE") {
      this.world.projectiles.push({
        id: `p_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        skillName: skill.name,
        slot,
        castId,
        x: f.x + Math.cos(angle) * (f.radius + skill.radius * 0.4),
        y: bodyY + Math.sin(angle) * (f.radius * 0.6),
        z: f.elevation, // stores shooter's elevation tier for +15% high-ground bonus
        vx: Math.cos(angle) * skill.speed,
        vy: Math.sin(angle) * skill.speed,
        angle,
        speed: skill.speed,
        radius: skill.radius,
        damage: skill.damage,
        color: skill.color,
        age: 0,
        maxDuration: skill.maxDuration,
        homing: skill.homing,
        piercing: skill.piercing,
        wallPass: skill.wallPass,
        splitCount: 0,
        hasHooks: skill.hasOnProjectileTick || skill.hasOnHit,
        effects: skill.effects,
        hitTargets: new Set(),
      });
    } else if (skill.type === "AOE_ZONE") {
      // Smart keyboard-friendly AoE placement: if enemy is ahead within cast range, snap near enemy so AoE never overshoots point-blank targets!
      const enemy = this.world.fighters[otherSlot(f.slot)];
      let tx = aimX;
      let ty = aimY;
      const dxEnemy = enemy.x - f.x;
      const enemyAhead = dxEnemy * f.facing > -20 && Math.hypot(dxEnemy, enemy.y - f.y) <= AOE_MAX_CAST_RANGE;
      if (enemyAhead && Math.abs(aimY - bodyY) <= 40) {
        tx = enemy.x;
        ty = enemy.y - FIGHTER_BODY_HEIGHT / 2;
      }
      const target = ArenaMap.clampDistance(f.x, bodyY, tx, ty, AOE_MAX_CAST_RANGE);
      const clamped = ArenaMap.clampToArena(target.x, target.y, 10);
      const isBurst = skill.duration <= AOE_BURST_THRESHOLD_SEC;
      const totalPulses = isBurst ? 1 : Math.max(1, Math.round(skill.duration / AOE_PULSE_INTERVAL_SEC));
      const pulseInterval = isBurst ? skill.duration : skill.duration / totalPulses;
      this.world.zones.push({
        id: `z_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        slot,
        castId,
        x: clamped.x,
        y: clamped.y,
        radius: skill.radius,
        color: skill.color,
        totalDamage: skill.damage,
        delay: skill.delay,
        elapsedDelay: 0,
        duration: skill.duration,
        elapsedActive: 0,
        isBurst,
        pulseInterval,
        pulseDamage: skill.damage / totalPulses,
        nextPulseAt: 0,
        pulsesDone: 0,
        totalPulses,
        effects: skill.effects,
        hasOnHit: skill.hasOnHit,
        firstHitTargets: new Set(),
      });
    } else if (skill.type === "DASH") {
      const speed = skill.distance / DASH_DURATION_SEC;
      f.dash = {
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        remaining: DASH_DURATION_SEC,
        damage: skill.damage,
        effects: skill.effects,
        slot,
        castId,
        hasOnHit: skill.hasOnHit,
        hitFighter: false,
        hitSummons: new Set(),
      };
      f.dashTrail = [{ x: f.x, y: f.y }];
      if (skill.iFrameDuration > 0) {
        f.iframeTimer = Math.max(f.iframeTimer, skill.iFrameDuration);
      }
    } else if (skill.type === "SHIELD") {
      f.shields.push({ amount: skill.absorb, remaining: skill.duration });
      if (skill.heal && skill.heal > 0) {
        const before = f.hp;
        f.hp = Math.min(f.maxHp, f.hp + skill.heal);
        const healed = Math.round(f.hp - before);
        this.spawnFloatingText(
          f.x,
          f.y - FIGHTER_BODY_HEIGHT - 12,
          `+${healed > 0 ? healed : skill.heal}`,
          "#4ade80",
        );
      }
      if (skill.stealthDuration && skill.stealthDuration > 0) {
        f.stealthTimer = Math.max(f.stealthTimer, skill.stealthDuration);
      }
      this.world.vfx.push({
        id: `v_${this.world.nextEntityId++}`,
        x: f.x,
        y: f.y - FIGHTER_BODY_HEIGHT / 2,
        radius: f.radius + 18,
        color: skill.color,
        age: 0,
        duration: 0.32,
        kind: "ring",
      });
    } else if (skill.type === "TRAP") {
      const mine = this.world.traps.filter((t) => t.ownerSlot === f.slot);
      while (mine.length >= skill.maxActive) {
        const oldest = mine.shift()!;
        const idx = this.world.traps.indexOf(oldest);
        if (idx !== -1) this.world.traps.splice(idx, 1);
      }
      const pos = ArenaMap.clampDistance(f.x, f.y, aimX, f.y, TRAP_MAX_PLACE_RANGE);
      const resolved = Physics.resolvePosition(pos.x, pos.y, 12);
      this.world.traps.push({
        id: `t_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        skillName: skill.name,
        slot,
        castId,
        x: resolved.x,
        y: f.y - 4,
        radius: skill.radius,
        damage: skill.damage,
        color: skill.color,
        age: 0,
        maxDuration: skill.duration,
        effects: skill.effects,
        hasOnHit: skill.hasOnHit,
      });
    } else if (skill.type === "SUMMON") {
      const mine = this.world.summons.filter((s) => s.ownerSlot === f.slot);
      while (mine.length >= skill.maxActive) {
        const oldest = mine.shift()!;
        const idx = this.world.summons.indexOf(oldest);
        if (idx !== -1) this.world.summons.splice(idx, 1);
      }
      const spawnPos = Physics.resolvePosition(
        f.x + f.facing * (f.radius + SUMMON_RADIUS + 10),
        f.y - SUMMON_RADIUS,
        SUMMON_RADIUS,
      );
      this.world.summons.push({
        id: `s_${this.world.nextEntityId++}`,
        ownerSlot: f.slot,
        slot,
        castId,
        x: spawnPos.x,
        y: spawnPos.y,
        radius: SUMMON_RADIUS,
        color: skill.color,
        hp: skill.hp,
        maxHp: skill.hp,
        damage: skill.damage,
        speed: skill.speed,
        age: 0,
        maxDuration: skill.duration,
        attackCooldown: 0.3,
        knockbackVx: 0,
        knockbackVy: 0,
        knockbackTimer: 0,
        effects: skill.effects,
        hasOnHit: skill.hasOnHit,
      });
    }
  }

  public async stepTick(dt: number = DT): Promise<void> {
    if (this.ended || this.paused || this.isTicking) return;
    this.isTicking = true;
    try {
      this.tick += 1;
      this.elapsedMatchSec += dt;
      if (this.mode === "PVP") {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      }
      if (this.cpuWarning && this.elapsedMatchSec >= this.cpuWarning.untilTime) {
        this.cpuWarning = null;
      }

      // Tick fighter timers & passive regen
      for (const slot of ["coder1", "coder2"] as const) {
        const f = this.world.fighters[slot];
        if (f.isDummy) {
          if (f.hp <= 0) {
            f.dummyRespawnTimer = (f.dummyRespawnTimer ?? DUMMY_RESPAWN_SEC) - dt;
            if (f.dummyRespawnTimer <= 0) {
              f.hp = f.maxHp;
              f.dummyRespawnTimer = 0;
              f.marks.clear();
            }
          } else if (this.dummyMoving) {
            f.x += (f.dummyDir ?? 1) * 140 * dt;
            if (f.x > 1060) f.dummyDir = -1;
            if (f.x < 640) f.dummyDir = 1;
            f.facing = f.dummyDir === 1 ? 1 : -1;
          }
          continue;
        }

        f.attackAnimTimer = Math.max(0, f.attackAnimTimer - dt);
        f.hurtAnimTimer = Math.max(0, f.hurtAnimTimer - dt);
        f.basicAttackCooldown = Math.max(0, f.basicAttackCooldown - dt);

        const wasStunned = f.stunTimer > 0;
        f.stunTimer = Math.max(0, f.stunTimer - dt);
        if (wasStunned && f.stunTimer === 0) {
          f.stunImmunityTimer = STUN_IMMUNITY_SEC;
        }
        f.overloadStunTimer = Math.max(0, f.overloadStunTimer - dt);
        f.stunImmunityTimer = Math.max(0, f.stunImmunityTimer - dt);
        f.slowTimer = Math.max(0, f.slowTimer - dt);
        if (f.slowTimer === 0) f.slowRatio = 0;
        f.iframeTimer = Math.max(0, f.iframeTimer - dt);
        f.stealthTimer = Math.max(0, f.stealthTimer - dt);
        f.empowerTimer = Math.max(0, f.empowerTimer - dt);
        if (f.empowerTimer === 0) f.empowerBonusDamage = 0;
        f.speedBoostTimer = Math.max(0, f.speedBoostTimer - dt);
        if (f.speedBoostTimer === 0) f.speedBoostRatio = 0;

        for (let i = 0; i < 4; i++) {
          f.cooldowns[i] = Math.max(0, f.cooldowns[i] - dt);
        }
        f.passiveCooldown = Math.max(0, f.passiveCooldown - dt);
        f.mana = Math.min(f.maxMana, f.mana + f.manaRegen * dt);

        // Shield expiration
        for (const s of f.shields) s.remaining -= dt;
        f.shields = f.shields.filter((s) => s.remaining > 0 && s.amount > 0.01);

        // Mark expiration
        for (const [tag, mk] of f.marks.entries()) {
          mk.remaining -= dt;
          if (mk.remaining <= 0) f.marks.delete(tag);
        }

        if (f.hp > 0) {
          // Low-HP latch re-arm
          if (!f.lowHpArmed && f.hp / f.maxHp >= LOW_HP_REARM_RATIO) {
            f.lowHpArmed = true;
          }
          this.triggerPassive(f, "ON_LOW_HP");
          if (this.summaries[slot].passive.trigger === "PERIODIC" && f.passiveCooldown <= 0) {
            this.triggerPassive(f, "PERIODIC");
          }
        }
      }

      // Accept new skill casts & collect Phase A hooks
      const phaseAInvs: Record<UserSlot, HookInvocation[]> = { coder1: [], coder2: [] };
      const phaseAMeta = new Map<
        string,
        { slot: UserSlot; hookType: "onCast" | "onProjectileTick" | "onHit"; castId: string; projectile?: ProjectileEntity }
      >();

      for (const slot of ["coder1", "coder2"] as const) {
        const f = this.world.fighters[slot];
        if (f.isDummy) continue;
        const stunned = f.stunTimer > 0 || f.overloadStunTimer > 0;

        // Finish active castTimer
        if (!stunned && f.castTimer > 0 && f.castSlot !== null && f.castId !== null) {
          f.castTimer = Math.max(0, f.castTimer - dt);
          if (f.castTimer === 0) {
            const cSlot = f.castSlot;
            const cId = f.castId;
            const aimX = f.aimX;
            const aimY = f.aimY;
            f.castSlot = null;
            f.castId = null;
            f.castTotalTime = 0;

            this.spawnSkillEntity(f, cSlot, cId, aimX, aimY);
            this.triggerPassive(f, "ON_SKILL_CAST");

            const skill = this.summaries[slot].skills[cSlot];
            if (skill.hasOnCast) {
              const hookId = `cast_${cId}`;
              phaseAMeta.set(hookId, { slot, hookType: "onCast", castId: cId });
              phaseAInvs[slot].push({
                hookId,
                hookType: "onCast",
                slot: cSlot,
                tick: this.tick,
                aim: { x: aimX, y: aimY },
                snapshot: this.buildSnapshot(f),
              });
            }
          }
        }

        // Start new cast if requested (uses latched pendingCastSlot so casts never drop)
        if (
          !stunned &&
          f.castTimer === 0 &&
          !f.dash &&
          f.pendingCastSlot !== null
        ) {
          const reqSlot = f.pendingCastSlot;
          f.pendingCastSlot = null;
          const skill = this.summaries[slot].skills[reqSlot];
          if (f.cooldowns[reqSlot] <= 0 && f.mana >= skill.cost.mana) {
            f.mana -= skill.cost.mana;
            f.cooldowns[reqSlot] = skill.cost.cooldown;
            const castId = `c_${this.castSeq++}`;
            // Instant cast feedback ring so players always see skills fire right when pressed
            this.world.vfx.push({
              id: `vc_${this.world.nextEntityId++}`,
              x: f.x,
              y: f.y - FIGHTER_BODY_HEIGHT / 2,
              radius: 28,
              color: skill.color,
              age: 0,
              duration: 0.18,
              kind: "ring",
            });
            if (skill.cost.castTime <= 0.001) {
              this.spawnSkillEntity(f, reqSlot, castId, f.aimX, f.aimY);
              this.triggerPassive(f, "ON_SKILL_CAST");
              if (skill.hasOnCast) {
                const hookId = `cast_${castId}`;
                phaseAMeta.set(hookId, { slot, hookType: "onCast", castId });
                phaseAInvs[slot].push({
                  hookId,
                  hookType: "onCast",
                  slot: reqSlot,
                  tick: this.tick,
                  aim: { x: f.aimX, y: f.aimY },
                  snapshot: this.buildSnapshot(f),
                });
              }
            } else {
              f.castSlot = reqSlot;
              f.castId = castId;
              f.castTotalTime = skill.cost.castTime;
              f.castTimer = skill.cost.castTime;
              f.castAimX = f.aimX;
              f.castAimY = f.aimY;
            }
          }
        }

        // Zero-mana basic attack (key A / J / X)
        if (!stunned && !f.dash && f.pendingBasicAttack && f.basicAttackCooldown <= 0 && f.castTimer === 0) {
          f.pendingBasicAttack = false;
          this.performBasicAttack(f);
        } else if (f.pendingBasicAttack && f.basicAttackCooldown > 0) {
          f.pendingBasicAttack = false;
        }
      }

      // Collect onProjectileTick hooks for Phase A
      for (const p of this.world.projectiles) {
        if (!p.hasHooks) continue;
        const skill = this.summaries[p.ownerSlot].skills[p.slot];
        if (!skill.hasOnProjectileTick) continue;
        const owner = this.world.fighters[p.ownerSlot];
        const hookId = `pt_${p.id}_${this.tick}`;
        phaseAMeta.set(hookId, {
          slot: p.ownerSlot,
          hookType: "onProjectileTick",
          castId: p.castId,
          projectile: p,
        });
        phaseAInvs[p.ownerSlot].push({
          hookId,
          hookType: "onProjectileTick",
          slot: p.slot,
          tick: this.tick,
          aim: { x: owner.aimX, y: owner.aimY },
          snapshot: this.buildSnapshot(owner, p),
        });
      }

      const usedMsThisTick: Record<UserSlot, number> = { coder1: 0, coder2: 0 };
      const hadHooks: Record<UserSlot, boolean> = {
        coder1: phaseAInvs.coder1.length > 0,
        coder2: phaseAInvs.coder2.length > 0,
      };

      // Phase A: run pre-physics hooks
      await this.runPhaseHooks(
        phaseAInvs,
        { coder1: HOOK_HARD_MS, coder2: HOOK_HARD_MS },
        phaseAMeta,
        usedMsThisTick,
      );

      // Phase B: Physics & Collision
      const hitEvents: PendingHitEvent[] = [];

      // Fighter movement, dashes, knockback
      for (const slot of ["coder1", "coder2"] as const) {
        const f = this.world.fighters[slot];
        if (f.isDummy) continue;
        const enemy = this.world.fighters[otherSlot(slot)];
        const stunned = f.stunTimer > 0 || f.overloadStunTimer > 0;

        if (f.dash) {
          f.pendingJump = false;
          const stepX = f.dash.vx * dt;
          const stepY = f.dash.vy * dt * 0.35;
          const resolved = Physics.resolvePosition(f.x + stepX, f.y + stepY, f.radius);
          f.x = resolved.x;
          f.y = resolved.y;
          f.facing = f.dash.vx >= 0 ? 1 : -1;
          f.dashTrail.push({ x: f.x, y: f.y - FIGHTER_BODY_HEIGHT / 2 });
          if (f.dashTrail.length > 8) f.dashTrail.shift();
          f.dash.remaining -= dt;

          const fCenterY = f.y - FIGHTER_BODY_HEIGHT / 2;
          const eCenterY = enemy.y - FIGHTER_BODY_HEIGHT / 2;
          if (f.dash.damage > 0) {
            if (!f.dash.hitFighter && Physics.circlesOverlap(f.x, fCenterY, f.radius, enemy.x, eCenterY, enemy.radius)) {
              f.dash.hitFighter = true;
              hitEvents.push({
                owner: f,
                target: enemy,
                slot: f.dash.slot,
                castId: f.dash.castId,
                damage: f.dash.damage,
                originX: f.x,
                originY: fCenterY,
                effects: f.dash.effects,
                hasOnHit: f.dash.hasOnHit,
                allowFullEffects: true,
                allowOnHitHook: true,
              });
            }
            for (const s of this.world.summons) {
              if (s.ownerSlot === slot || f.dash.hitSummons.has(s.id)) continue;
              if (Physics.circlesOverlap(f.x, fCenterY, f.radius, s.x, s.y, s.radius)) {
                f.dash.hitSummons.add(s.id);
                this.dealDamageToSummon(f, s, f.dash.damage, f.x, fCenterY, f.dash.effects);
              }
            }
          }

          if (f.dash.remaining <= 0) {
            f.dash = null;
          }
        } else {
          if (!stunned) {
            if (f.pendingJump) {
              const jumped = Physics.tryJump(f);
              f.pendingJump = false;
              if (jumped) {
                this.world.vfx.push({
                  id: `v_${this.world.nextEntityId++}`,
                  x: f.x,
                  y: f.y - 4,
                  radius: jumped === "double" ? 26 : 18,
                  color: jumped === "double" ? "#e0f2fe" : "#cbd5e1",
                  age: 0,
                  duration: 0.22,
                  kind: "ring",
                });
              }
            }
            Physics.moveFighter(f, f.input.moveX, f.input.moveY, dt);
          } else {
            f.pendingJump = false;
            f.vx = 0;
          }
          if (f.dashTrail.length > 0) f.dashTrail.shift();
        }
        Physics.applyGravity(f, dt, f.input.moveY === 1);
        Physics.applyKnockback(f, dt);
      }

      // Projectiles update & collisions
      const aliveProjectiles: ProjectileEntity[] = [];
      for (const p of this.world.projectiles) {
        const owner = this.world.fighters[p.ownerSlot];
        const enemy = this.world.fighters[otherSlot(p.ownerSlot)];

        if (p.homing) {
          const desired = Math.atan2(enemy.y - p.y, enemy.x - p.x);
          const diff = clamp(normalizeAngle(desired - p.angle), -HOMING_TURN_RATE, HOMING_TURN_RATE);
          p.angle = normalizeAngle(p.angle + diff);
          p.vx = Math.cos(p.angle) * p.speed;
          p.vy = Math.sin(p.angle) * p.speed;
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.age += dt;

        if (p.age >= p.maxDuration || ArenaMap.isOutOfBounds(p.x, p.y, p.radius)) {
          continue;
        }
        if (!p.wallPass && ArenaMap.hitsPillar(p.x, p.y, p.radius)) {
          continue;
        }

        let consumed = false;
        // Check enemy summons first (no onHit / no marks)
        for (const s of this.world.summons) {
          if (s.ownerSlot === p.ownerSlot || p.hitTargets.has(s.id)) continue;
          if (Physics.circlesOverlap(p.x, p.y, p.radius, s.x, s.y, s.radius)) {
            p.hitTargets.add(s.id);
            this.dealDamageToSummon(owner, s, p.damage, p.x, p.y, p.effects);
            if (!p.piercing) {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) continue;

        // Check enemy fighter body hitbox (side-view: feet at y, body center at y - FIGHTER_BODY_HEIGHT/2)
        const enemyBodyY = enemy.y - FIGHTER_BODY_HEIGHT / 2;
        if (
          !p.hitTargets.has(enemy.slot) &&
          Physics.circlesOverlap(p.x, p.y, p.radius, enemy.x, enemyBodyY, FIGHTER_BODY_HEIGHT / 2)
        ) {
          p.hitTargets.add(enemy.slot);
          const dmgMult = p.z > enemy.elevation ? 1 + HIGH_GROUND_DAMAGE_BONUS : 1;
          hitEvents.push({
            owner,
            target: enemy,
            slot: p.slot,
            castId: p.castId,
            damage: p.damage * dmgMult,
            originX: p.x,
            originY: p.y,
            effects: p.effects,
            hasOnHit: p.hasHooks && this.summaries[p.ownerSlot].skills[p.slot].hasOnHit,
            allowFullEffects: true,
            allowOnHitHook: true,
            sourceProj: p,
          });
          if (!p.piercing) continue;
        }
        aliveProjectiles.push(p);
      }
      this.world.projectiles = aliveProjectiles;

      // AoE Zones update
      const aliveZones = [];
      for (const z of this.world.zones) {
        const owner = this.world.fighters[z.ownerSlot];
        const enemy = this.world.fighters[otherSlot(z.ownerSlot)];

        if (z.elapsedDelay < z.delay) {
          z.elapsedDelay += dt;
          aliveZones.push(z);
          continue;
        }

        z.elapsedActive += dt;
        while (z.pulsesDone < z.totalPulses && z.elapsedActive >= z.nextPulseAt - 1e-6) {
          z.pulsesDone += 1;
          z.nextPulseAt += z.pulseInterval;
          if (Physics.circlesOverlap(z.x, z.y, z.radius, enemy.x, enemy.y - FIGHTER_BODY_HEIGHT / 2, FIGHTER_BODY_HEIGHT / 2)) {
            const isFirst = !z.firstHitTargets.has(enemy.slot);
            z.firstHitTargets.add(enemy.slot);
            hitEvents.push({
              owner,
              target: enemy,
              slot: z.slot,
              castId: z.castId,
              damage: z.pulseDamage,
              originX: z.x,
              originY: z.y,
              effects: z.effects,
              hasOnHit: z.hasOnHit,
              allowFullEffects: isFirst,
              allowOnHitHook: isFirst,
            });
          }
          for (const s of this.world.summons) {
            if (s.ownerSlot === z.ownerSlot) continue;
            if (Physics.circlesOverlap(z.x, z.y, z.radius, s.x, s.y, s.radius)) {
              this.dealDamageToSummon(owner, s, z.pulseDamage, z.x, z.y, z.effects);
            }
          }
        }

        if (z.elapsedActive < z.duration || z.pulsesDone < z.totalPulses) {
          aliveZones.push(z);
        }
      }
      this.world.zones = aliveZones;

      // Traps update
      const aliveTraps = [];
      for (const t of this.world.traps) {
        t.age += dt;
        if (t.age >= t.maxDuration) continue;
        if (t.age >= TRAP_ARM_DELAY_SEC) {
          const owner = this.world.fighters[t.ownerSlot];
          const enemy = this.world.fighters[otherSlot(t.ownerSlot)];
          if (Physics.circlesOverlap(t.x, t.y, t.radius, enemy.x, enemy.y - 24, 24)) {
            hitEvents.push({
              owner,
              target: enemy,
              slot: t.slot,
              castId: t.castId,
              damage: t.damage,
              originX: t.x,
              originY: t.y,
              effects: t.effects,
              hasOnHit: t.hasOnHit,
              allowFullEffects: true,
              allowOnHitHook: true,
            });
            this.world.vfx.push({
              id: `v_${this.world.nextEntityId++}`,
              x: t.x,
              y: t.y,
              radius: t.radius,
              color: t.color,
              age: 0,
              duration: 0.25,
              kind: "burst",
            });
            continue;
          }
        }
        aliveTraps.push(t);
      }
      this.world.traps = aliveTraps;

      // Summons update & melee
      const aliveSummons: SummonEntity[] = [];
      for (const s of this.world.summons) {
        s.age += dt;
        if (s.hp <= 0 || s.age >= s.maxDuration) continue;
        const owner = this.world.fighters[s.ownerSlot];
        const enemy = this.world.fighters[otherSlot(s.ownerSlot)];

        const dx = enemy.x - s.x;
        const dy = (enemy.y - 24) - s.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-4) {
          const resolved = Physics.resolvePosition(
            s.x + (dx / dist) * s.speed * dt,
            s.y + (dy / dist) * s.speed * dt,
            s.radius,
          );
          s.x = resolved.x;
          s.y = resolved.y;
        }
        if (s.knockbackTimer > 0) {
          const factor = clamp(s.knockbackTimer / KNOCKBACK_DURATION_SEC, 0, 1);
          const resolved = Physics.resolvePosition(
            s.x + s.knockbackVx * factor * dt,
            s.y + s.knockbackVy * factor * dt,
            s.radius,
          );
          s.x = resolved.x;
          s.y = resolved.y;
          s.knockbackTimer = Math.max(0, s.knockbackTimer - dt);
        }

        s.attackCooldown = Math.max(0, s.attackCooldown - dt);
        if (s.attackCooldown <= 0 && dist <= 36 + enemy.radius) {
          s.attackCooldown = SUMMON_ATTACK_INTERVAL_SEC;
          hitEvents.push({
            owner,
            target: enemy,
            slot: s.slot,
            castId: s.castId,
            damage: s.damage,
            originX: s.x,
            originY: s.y,
            effects: s.effects,
            hasOnHit: s.hasOnHit,
            allowFullEffects: true,
            allowOnHitHook: true,
          });
        }
        aliveSummons.push(s);
      }
      this.world.summons = aliveSummons;

      // Phase C: run onHit hooks for enemy fighter hits with remaining tick budget
      const phaseCInvs: Record<UserSlot, HookInvocation[]> = { coder1: [], coder2: [] };
      const phaseCMeta = new Map<
        string,
        { slot: UserSlot; hookType: "onCast" | "onProjectileTick" | "onHit"; castId: string }
      >();
      const eventToHookId = new Map<PendingHitEvent, string>();

      for (let i = 0; i < hitEvents.length; i++) {
        const ev = hitEvents[i];
        if (!ev.allowOnHitHook || !ev.hasOnHit || ev.target.iframeTimer > 0) continue;
        const hookId = `hit_${this.tick}_${i}`;
        eventToHookId.set(ev, hookId);
        phaseCMeta.set(hookId, { slot: ev.owner.slot, hookType: "onHit", castId: ev.castId });
        phaseCInvs[ev.owner.slot].push({
          hookId,
          hookType: "onHit",
          slot: ev.slot,
          tick: this.tick,
          aim: { x: ev.owner.aimX, y: ev.owner.aimY },
          snapshot: this.buildSnapshot(ev.owner),
        });
        hadHooks[ev.owner.slot] = true;
      }

      const bonusByHook = await this.runPhaseHooks(
        phaseCInvs,
        {
          coder1: Math.max(1, HOOK_HARD_MS - usedMsThisTick.coder1),
          coder2: Math.max(1, HOOK_HARD_MS - usedMsThisTick.coder2),
        },
        phaseCMeta,
        usedMsThisTick,
      );

      // Apply hit damages + passives + mark bonus damage
      for (const ev of hitEvents) {
        if (ev.target.iframeTimer > 0) continue;
        const hookId = eventToHookId.get(ev);
        const markBonus = hookId ? bonusByHook.get(hookId) ?? 0 : 0;
        let empowerBonus = 0;
        if (ev.owner.empowerTimer > 0 && ev.owner.empowerBonusDamage > 0) {
          empowerBonus = ev.owner.empowerBonusDamage;
          ev.owner.empowerTimer = 0;
          ev.owner.empowerBonusDamage = 0;
        }
        const passiveBonus = this.triggerPassive(ev.owner, "ON_HIT");
        const dealt = this.dealDamageToFighter(
          ev.owner,
          ev.target,
          ev.damage + markBonus + empowerBonus + passiveBonus,
          ev.originX,
          ev.originY,
          ev.effects,
          ev.allowFullEffects,
        );
        if (dealt > 0 && ev.allowOnHitHook) {
          ev.owner.stats.hitsLanded += 1;
        }
      }

      // Soft CPU watchdog tracking (2.0ms x 5 consecutive hook ticks)
      for (const slot of ["coder1", "coder2"] as const) {
        if (!hadHooks[slot]) continue;
        const f = this.world.fighters[slot];
        f.stats.hookTicks += 1;
        f.stats.totalHookMs += usedMsThisTick[slot];
        f.stats.avgHookMs = Math.round((f.stats.totalHookMs / f.stats.hookTicks) * 100) / 100;
        if (f.overloadStunTimer <= 0) {
          if (usedMsThisTick[slot] > HOOK_SOFT_MS) {
            f.consecutiveSlowTicks += 1;
            if (f.consecutiveSlowTicks >= HOOK_CONSECUTIVE_LIMIT) {
              this.triggerCpuOverload(slot, `> ${HOOK_SOFT_MS}ms x ${HOOK_CONSECUTIVE_LIMIT} tick`);
            }
          } else {
            f.consecutiveSlowTicks = 0;
          }
        }
      }

      // Sudden Death ring damage (directly to HP, ignores shield)
      if (this.mode === "PVP" && this.timeRemaining <= SUDDEN_DEATH_SEC) {
        const zr = this.currentZoneRadius();
        for (const slot of ["coder1", "coder2"] as const) {
          const f = this.world.fighters[slot];
          const dist = Math.hypot(f.x - ARENA_CENTER.x, f.y - ARENA_CENTER.y);
          if (dist > zr) {
            f.hp = Math.max(0, f.hp - SUDDEN_DEATH_DPS * dt);
          }
        }
      }

      // VFX, slashes & floating damage text aging
      for (const v of this.world.vfx) v.age += dt;
      this.world.vfx = this.world.vfx.filter((v) => v.age < v.duration);
      if (this.world.slashes) {
        for (const sl of this.world.slashes) sl.age += dt;
        this.world.slashes = this.world.slashes.filter((sl) => sl.age < sl.duration);
      }
      if (this.world.floatingTexts) {
        for (const ft of this.world.floatingTexts) {
          ft.age += dt;
          ft.y -= 42 * dt;
        }
        this.world.floatingTexts = this.world.floatingTexts.filter((ft) => ft.age < ft.duration);
      }

      // Check match end conditions (PvP only)
      if (this.mode === "PVP") {
        const f1 = this.world.fighters.coder1;
        const f2 = this.world.fighters.coder2;
        if (f1.hp <= 0 && f2.hp <= 0) {
          this.finishMatch("DRAW", "KO");
        } else if (f1.hp <= 0) {
          this.finishMatch("coder2", "KO");
        } else if (f2.hp <= 0) {
          this.finishMatch("coder1", "KO");
        } else if (this.timeRemaining <= 0) {
          const r1 = f1.hp / f1.maxHp;
          const r2 = f2.hp / f2.maxHp;
          if (Math.abs(r1 - r2) < 1e-4) this.finishMatch("DRAW", "TIMEOUT");
          else this.finishMatch(r1 > r2 ? "coder1" : "coder2", "TIMEOUT");
        }
      }

      if (!this.ended && this.tick % STATE_BROADCAST_EVERY_TICKS === 0) {
        this.onState(this.getRenderState());
      }
    } finally {
      this.isTicking = false;
    }
  }

  public forceEnd(winner: MatchWinner, reason: MatchEndReason): void {
    this.finishMatch(winner, reason);
  }

  private finishMatch(winner: MatchWinner, reason: MatchEndReason): void {
    if (this.ended) return;
    this.ended = true;
    this.stopLoop();
    const c1 = this.world.fighters.coder1.stats;
    const c2 = this.world.fighters.coder2.stats;
    this.onEnd({
      winner,
      reason,
      durationSec: Math.round(this.elapsedMatchSec * 10) / 10,
      stats: {
        coder1: {
          damageDealt: Math.round(c1.damageDealt),
          damageBlocked: Math.round(c1.damageBlocked),
          hitsLanded: c1.hitsLanded,
          cpuOverloads: c1.cpuOverloads,
          avgHookMs: c1.avgHookMs,
        },
        coder2: {
          damageDealt: Math.round(c2.damageDealt),
          damageBlocked: Math.round(c2.damageBlocked),
          hitsLanded: c2.hitsLanded,
          cpuOverloads: c2.cpuOverloads,
          avgHookMs: c2.avgHookMs,
        },
      },
      fullLoadouts: {
        coder1: this.summaries.coder1,
        coder2: this.summaries.coder2,
      },
      rematchReady: { coder1: false, coder2: false },
    });
  }

  private toRenderFighter(f: FighterEntity): RenderFighter {
    let animState: RenderFighter["animState"] = "idle";
    if (f.hurtAnimTimer > 0 || f.stunTimer > 0 || f.overloadStunTimer > 0) animState = "hurt";
    else if (f.attackAnimTimer > 0 || f.castTimer > 0 || f.dash !== null) animState = "attack";
    else if (!f.grounded && f.vy < 0) animState = "jump";
    else if (!f.grounded && f.vy >= 0) animState = "fall";
    else if (Math.abs(f.vx) > 10) animState = "run";

    return {
      slot: f.slot,
      name: f.name,
      color: f.color,
      x: Math.round(f.x * 10) / 10,
      y: Math.round(f.y * 10) / 10,
      z: Math.round(Math.max(0, GROUND_Y - f.y) * 10) / 10,
      vx: Math.round(f.vx * 10) / 10,
      vy: Math.round(f.vy * 10) / 10,
      facing: f.facing,
      elevation: f.elevation,
      grounded: f.grounded,
      animState,
      aimAngle: f.aimAngle,
      radius: f.radius,
      hp: Math.round(f.hp * 10) / 10,
      maxHp: f.maxHp,
      shield: Math.round(totalShield(f) * 10) / 10,
      mana: Math.round(f.mana * 10) / 10,
      maxMana: f.maxMana,
      cooldowns: [
        Math.round(f.cooldowns[0] * 10) / 10,
        Math.round(f.cooldowns[1] * 10) / 10,
        Math.round(f.cooldowns[2] * 10) / 10,
        Math.round(f.cooldowns[3] * 10) / 10,
      ],
      passiveCooldown: Math.round(f.passiveCooldown * 10) / 10,
      castProgress:
        f.castTimer > 0 && f.castTotalTime > 0
          ? clamp(1 - f.castTimer / f.castTotalTime, 0, 1)
          : 0,
      castSkillName:
        f.castSlot !== null ? this.summaries[f.slot].skills[f.castSlot].name : null,
      stunned: f.stunTimer > 0,
      overloaded: f.overloadStunTimer > 0,
      stunImmune: f.stunImmunityTimer > 0,
      slowed: f.slowTimer > 0,
      iframe: f.iframeTimer > 0,
      stealth: f.stealthTimer > 0,
      empowered: f.empowerTimer > 0,
      dashing: f.dash !== null,
      dashTrail: f.dashTrail,
      marks: Array.from(f.marks.entries()).map(([tag, st]) => ({
        tag,
        stacks: st.stacks,
        remaining: Math.round(st.remaining * 10) / 10,
      })),
      isDummy: f.isDummy,
    };
  }

  public getRenderState(): RenderState {
    return {
      tick: this.tick,
      serverTime: Date.now(),
      mode: this.mode,
      timeRemaining: Math.round(this.timeRemaining * 10) / 10,
      suddenDeathActive: this.mode === "PVP" && this.timeRemaining <= SUDDEN_DEATH_SEC,
      zoneRadius: Math.round(this.currentZoneRadius()),
      paused: this.paused,
      dummyMoving: this.mode === "PRACTICE" ? this.dummyMoving : undefined,
      fighters: {
        coder1: this.toRenderFighter(this.world.fighters.coder1),
        coder2: this.toRenderFighter(this.world.fighters.coder2),
      },
      projectiles: this.world.projectiles.map((p) => ({
        id: p.id,
        ownerSlot: p.ownerSlot,
        skillName: p.skillName,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        z: Math.round(p.z * 10) / 10,
        vx: p.vx,
        vy: p.vy,
        radius: p.radius,
        color: p.color,
        wallPass: p.wallPass,
        piercing: p.piercing,
        homing: p.homing,
      })),
      zones: this.world.zones.map((z) => ({
        id: z.id,
        ownerSlot: z.ownerSlot,
        x: z.x,
        y: z.y,
        radius: z.radius,
        color: z.color,
        armed: z.elapsedDelay >= z.delay,
        progress:
          z.elapsedDelay < z.delay
            ? clamp(z.elapsedDelay / z.delay, 0, 1)
            : clamp(1 - z.elapsedActive / z.duration, 0, 1),
      })),
      traps: this.world.traps.map((t) => ({
        id: t.id,
        ownerSlot: t.ownerSlot,
        skillName: t.skillName,
        x: t.x,
        y: t.y,
        radius: t.radius,
        color: t.color,
        armed: t.age >= TRAP_ARM_DELAY_SEC,
      })),
      summons: this.world.summons.map((s) => ({
        id: s.id,
        ownerSlot: s.ownerSlot,
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        radius: s.radius,
        color: s.color,
        hp: Math.round(s.hp),
        maxHp: s.maxHp,
      })),
      vfx: this.world.vfx.map((v) => ({
        id: v.id,
        x: v.x,
        y: v.y,
        radius: v.radius,
        color: v.color,
        alpha: clamp(1 - v.age / v.duration, 0, 1),
        kind: v.kind,
      })),
      slashes: (this.world.slashes ?? []).map((sl) => ({
        id: sl.id,
        ownerSlot: sl.ownerSlot,
        x: sl.x,
        y: sl.y,
        facing: sl.facing,
        radius: sl.radius,
        color: sl.color,
        alpha: clamp(1 - sl.age / sl.duration, 0, 1),
      })),
      floatingTexts: (this.world.floatingTexts ?? []).map((ft) => ({
        id: ft.id,
        x: ft.x,
        y: ft.y,
        text: ft.text,
        color: ft.color,
        alpha: clamp(1 - ft.age / ft.duration, 0, 1),
      })),
      cpuWarning: this.cpuWarning,
    };
  }

  public async dispose(): Promise<void> {
    this.stopLoop();
    for (const runner of Object.values(this.runners)) {
      if (runner) {
        await runner.dispose();
      }
    }
  }
}
