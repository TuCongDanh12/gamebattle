import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GROUND_Y,
  FIGHTER_RADIUS,
  MAX_VFX,
  STAGE_LEFT_X,
  STAGE_RIGHT_X,
  STEER_MAX_RAD,
} from "@arena/shared";
import { ArenaMap } from "../src/engine/ArenaMap.js";
import { Physics } from "../src/engine/Physics.js";
import { CommandProcessor } from "../src/engine/CommandProcessor.js";
import type { EngineWorldState, FighterEntity, ProjectileEntity } from "../src/engine/types.js";

function makeFighter(slot: "coder1" | "coder2", x: number, y: number): FighterEntity {
  return {
    slot,
    name: slot,
    color: slot === "coder1" ? "#38bdf8" : "#fb7185",
    x,
    y,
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
    aimX: x + 100,
    aimY: y,
    aimAngle: 0,
    radius: FIGHTER_RADIUS,
    hp: 240,
    maxHp: 240,
    mana: 100,
    maxMana: 100,
    moveSpeed: 280,
    manaRegen: 12,
    shields: [],
    cooldowns: [4, 4, 4, 4],
    passiveCooldown: 0,
    lowHpArmed: true,
    empowerTimer: 0,
    empowerBonusDamage: 0,
    speedBoostTimer: 0,
    speedBoostRatio: 0,
    castTimer: 0,
    castTotalTime: 0,
    castSlot: null,
    castId: null,
    castAimX: x + 100,
    castAimY: y,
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
      hookTicks: 0,
      totalHookMs: 0,
    },
    input: { seq: 0, moveX: 0, moveY: 0, aimX: x + 100, aimY: y, castSlot: null },
    pendingCastSlot: null,
    pendingJump: false,
    pendingBasicAttack: false,
  };
}

function makeWorld(p?: ProjectileEntity): EngineWorldState {
  return {
    fighters: {
      coder1: makeFighter("coder1", 180, 360),
      coder2: makeFighter("coder2", 600, 360),
    },
    projectiles: p ? [p] : [],
    zones: [],
    traps: [],
    summons: [],
    vfx: [],
    nextEntityId: 10,
  };
}

describe("ArenaMap & Physics (side-view platformer)", () => {
  it("clamps fighters inside side-view stage walls and floor, and finds one-way platforms", () => {
    const clamped = ArenaMap.clampToArena(-50, 999, FIGHTER_RADIUS);
    assert.equal(clamped.x, STAGE_LEFT_X + FIGHTER_RADIUS);
    assert.equal(clamped.y, GROUND_Y);
    assert.equal(ArenaMap.isOutOfBounds(STAGE_RIGHT_X + 100, 100, 10), true);

    const landed = ArenaMap.findPlatformAt(280, 430, 445);
    assert.ok(landed, "Should land on left Tier 1 platform lt1 (y=440)");
    assert.equal(landed.elevation, 1);
    assert.equal(ArenaMap.getElevationAt(280, 440), 1);
    assert.equal(ArenaMap.getElevationAt(600, 375), 3);
  });

  it("moves horizontally at moveSpeed and updates facing direction", () => {
    const f = makeFighter("coder1", 380, GROUND_Y);
    Physics.moveFighter(f, 1, 0, 0.5);
    assert.ok(Math.abs(f.x - (380 + 280 * 0.5)) < 0.5);
    assert.equal(f.facing, 1);
    Physics.moveFighter(f, -1, 0, 0.25);
    assert.equal(f.facing, -1);
  });
});

describe("CommandProcessor caps & permissions", () => {
  it("clamps steerAngle to +-0.12 rad and ignores steer in onCast", () => {
    const proj: ProjectileEntity = {
      id: "p1",
      ownerSlot: "coder1",
      slot: 0,
      castId: "c1",
      x: 300,
      y: 360,
      z: 0,
      vx: 500,
      vy: 0,
      angle: 0,
      speed: 500,
      radius: 12,
      damage: 30,
      color: "#38bdf8",
      age: 0,
      maxDuration: 1.5,
      homing: false,
      piercing: false,
      wallPass: false,
      splitCount: 0,
      hasHooks: true,
      effects: [],
      hitTargets: new Set(),
    };
    const world = makeWorld(proj);
    const cp = new CommandProcessor();

    cp.applyCommands(
      world,
      world.fighters.coder1,
      world.fighters.coder2,
      { hookType: "onCast", castId: "c1", projectile: proj },
      [{ type: "steerAngle", deltaRad: 1.0 }],
    );
    assert.equal(proj.angle, 0);

    cp.applyCommands(
      world,
      world.fighters.coder1,
      world.fighters.coder2,
      { hookType: "onProjectileTick", castId: "c1", projectile: proj },
      [{ type: "steerAngle", deltaRad: 10.0 }],
    );
    assert.ok(Math.abs(proj.angle - STEER_MAX_RAD) < 1e-6);
  });

  it("splits projectile once into 3 children with no hooks, respecting 12 entity cap", () => {
    const proj: ProjectileEntity = {
      id: "p1",
      ownerSlot: "coder1",
      slot: 0,
      castId: "c1",
      x: 300,
      y: 360,
      z: 0,
      vx: 500,
      vy: 0,
      angle: 0,
      speed: 500,
      radius: 12,
      damage: 30,
      color: "#38bdf8",
      age: 0.2,
      maxDuration: 1.5,
      homing: false,
      piercing: false,
      wallPass: true,
      splitCount: 0,
      hasHooks: true,
      effects: [],
      hitTargets: new Set(),
    };
    const world = makeWorld(proj);
    const cp = new CommandProcessor();

    cp.applyCommands(
      world,
      world.fighters.coder1,
      world.fighters.coder2,
      { hookType: "onProjectileTick", castId: "c1", projectile: proj },
      [{ type: "split", count: 3 }],
    );
    assert.equal(world.projectiles.length, 3);
    assert.ok(world.projectiles.every((c) => c.damage === 10));
    assert.ok(world.projectiles.every((c) => c.radius === 9));
    assert.ok(world.projectiles.every((c) => c.splitCount === 1));
    assert.ok(world.projectiles.every((c) => c.hasHooks === false));

    // Second split on child must be ignored
    cp.applyCommands(
      world,
      world.fighters.coder1,
      world.fighters.coder2,
      { hookType: "onProjectileTick", castId: "c1", projectile: world.projectiles[0] },
      [{ type: "split", count: 2 }],
    );
    assert.equal(world.projectiles.length, 3);

    // At 12 owner entities, split is blocked
    const fresh: ProjectileEntity = { ...proj, id: "p_fresh", splitCount: 0, hitTargets: new Set() };
    world.projectiles = [fresh];
    for (let i = 0; i < 11; i++) {
      world.traps.push({
        id: `t${i}`,
        ownerSlot: "coder1",
        slot: 2,
        castId: `ct${i}`,
        x: 100 + i * 5,
        y: 100,
        radius: 30,
        damage: 20,
        color: "#ff0",
        age: 1,
        maxDuration: 10,
        effects: [],
        hasOnHit: false,
      });
    }
    cp.applyCommands(
      world,
      world.fighters.coder1,
      world.fighters.coder2,
      { hookType: "onProjectileTick", castId: "c_fresh", projectile: fresh },
      [{ type: "split", count: 2 }],
    );
    assert.equal(world.projectiles.length, 1);
  });

  it("caps marks, consumeMark effects, reduceCooldown once per castId, and VFX cap 30", () => {
    const world = makeWorld();
    const cp = new CommandProcessor();
    const self = world.fighters.coder1;
    const enemy = world.fighters.coder2;

    // addMark ignored in onCast
    cp.applyCommands(
      world,
      self,
      enemy,
      { hookType: "onCast", castId: "c1" },
      [{ type: "addMark", tag: "burn", durationSec: 99 }],
    );
    assert.equal(enemy.marks.size, 0);

    // Add 7 marks in onHit -> capped at 5 stacks, 4.0s duration
    for (let i = 0; i < 7; i++) {
      cp.applyCommands(
        world,
        self,
        enemy,
        { hookType: "onHit", castId: `h${i}` },
        [{ type: "addMark", tag: "burn", durationSec: 99 }],
      );
    }
    const burn = enemy.marks.get("burn");
    assert.ok(burn);
    assert.equal(burn.stacks, 5);
    assert.equal(burn.remaining, 4.0);

    // Consume -> BONUS_DAMAGE capped at 25
    const r = cp.applyCommands(
      world,
      self,
      enemy,
      { hookType: "onHit", castId: "hc" },
      [{ type: "consumeMark", tag: "burn", effect: "BONUS_DAMAGE" }],
    );
    assert.equal(r.bonusDamage, 25);
    assert.equal(enemy.marks.has("burn"), false);

    // REDUCE_CD mark cap 1.6s
    self.cooldowns = [5, 5, 5, 5];
    enemy.marks.set("frost", { stacks: 5, remaining: 3 });
    cp.applyCommands(
      world,
      self,
      enemy,
      { hookType: "onHit", castId: "hr" },
      [{ type: "consumeMark", tag: "frost", effect: "REDUCE_CD" }],
    );
    assert.ok(Math.abs(self.cooldowns[0] - 3.4) < 1e-6);

    // reduceCooldown capped at 1.5s and only once per castId
    self.cooldowns = [5, 5, 5, 5];
    cp.applyCommands(
      world,
      self,
      enemy,
      { hookType: "onHit", castId: "same_cast" },
      [
        { type: "reduceCooldown", slot: 0, sec: 10 },
        { type: "reduceCooldown", slot: 0, sec: 10 },
      ],
    );
    assert.ok(Math.abs(self.cooldowns[0] - 3.5) < 1e-6);

    // VFX cap 30 and radius clamp [5, 120]
    const vfxCmds = Array.from({ length: 40 }, () => ({
      type: "spawnVfx" as const,
      vfx: { x: 100, y: 100, radius: 999, color: "#fff", duration: 0.5 },
    }));
    cp.applyCommands(world, self, enemy, { hookType: "onCast", castId: "cv" }, vfxCmds);
    assert.equal(world.vfx.length, MAX_VFX);
    assert.equal(world.vfx[0].radius, 120);
  });
});
