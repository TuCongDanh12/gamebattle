import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DT,
  defineSkill,
  defineFighter,
  extractFighterSummary,
  type BattleInputPayload,
  type FighterCompiledSummary,
  type MatchEndPayload,
  type HookBatchRequest,
} from "@arena/shared";
import { GameRoom } from "../src/engine/GameRoom.js";
import type { BatchExecResult } from "../src/compiler/SandboxRunner.js";

function makeSummary(overrides?: {
  hp?: number;
  passive?: Parameters<typeof defineFighter>[0]["passive"];
  skills?: [
    ReturnType<typeof defineSkill>,
    ReturnType<typeof defineSkill>,
    ReturnType<typeof defineSkill>,
    ReturnType<typeof defineSkill>,
  ];
  name?: string;
}): FighterCompiledSummary {
  const skills = overrides?.skills ?? [
    defineSkill({
      name: "Bolt",
      type: "PROJECTILE",
      color: "#38bdf8",
      damage: 30,
      speed: 600,
      radius: 12,
      maxDuration: 1.8,
      effects: [{ type: "STUN", duration: 0.4 }],
    }),
    defineSkill({
      name: "Pulse",
      type: "AOE_ZONE",
      color: "#a78bfa",
      damage: 40,
      radius: 90,
      delay: 0.35,
      duration: 1.0,
      effects: [{ type: "STUN", duration: 0.3 }],
    }),
    defineSkill({
      name: "Trap",
      type: "TRAP",
      color: "#fbbf24",
      damage: 30,
      radius: 40,
      maxActive: 1,
      duration: 8,
    }),
    defineSkill({
      name: "Pet",
      type: "SUMMON",
      color: "#34d399",
      damage: 10,
      hp: 30,
      speed: 200,
      duration: 8,
      maxActive: 1,
    }),
  ];
  const f = defineFighter({
    name: overrides?.name ?? "Tester",
    color: "#38bdf8",
    stats: { hp: overrides?.hp ?? 25, speed: 30, manaRegen: 30 },
    skills,
    passive: overrides?.passive ?? {
      name: "Heal",
      trigger: "ON_LOW_HP",
      cooldown: 4,
      action: { type: "HEAL", amount: 25 },
    },
  });
  return extractFighterSummary(f);
}

function makeFakeRunner(
  handler: (req: HookBatchRequest, deadlineMs: number) => BatchExecResult,
) {
  return {
    isReady: () => true,
    runHookBatch: async (req: HookBatchRequest, deadlineMs: number) => handler(req, deadlineMs),
    respawn: async () => ({ ok: true as const, summary: makeSummary() }),
    dispose: async () => {},
  };
}

describe("GameRoom 60Hz Engine", () => {
  it("sanitizes malformed battle:input payloads without producing NaN", async () => {
    const room = new GameRoom({
      matchId: "m1",
      mode: "PVP",
      fighters: { coder1: makeSummary(), coder2: makeSummary() },
      runners: {},
      onState: () => {},
      onEnd: () => {},
    });
    room.setInput("coder1", {
      seq: 1,
      moveX: 99 as -1,
      moveY: Number.NaN as 0,
      aimX: Number.NaN,
      aimY: Infinity,
      castSlot: 7 as 0,
    } as BattleInputPayload);
    await room.stepTick(DT);
    const st = room.getRenderState();
    assert.ok(Number.isFinite(st.fighters.coder1.x));
    assert.ok(Number.isFinite(st.fighters.coder1.y));
    assert.ok(Number.isFinite(st.fighters.coder1.aimAngle));
  });

  it("applies AOE_ZONE pulse damage summing exactly to damage and fires onHit once per target", async () => {
    let onHitCalls = 0;
    const f1 = makeSummary({
      skills: [
        defineSkill({
          name: "Pulse",
          type: "AOE_ZONE",
          color: "#a78bfa",
          damage: 40,
          radius: 100,
          delay: 0.35,
          duration: 1.0,
          hooks: { onHit: () => {} },
        }),
        defineSkill({ name: "S1", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S2", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S3", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
      ],
    });
    const room = new GameRoom({
      matchId: "m_aoe",
      mode: "PVP",
      fighters: { coder1: f1, coder2: makeSummary({ hp: 40 }) },
      runners: {
        coder1: makeFakeRunner((req) => {
          for (const inv of req.invocations) {
            if (inv.hookType === "onHit") onHitCalls++;
          }
          return {
            timedOut: false,
            totalDurationMs: 0.2,
            results: req.invocations.map((i) => ({ hookId: i.hookId, commands: [] })),
          };
        }),
      },
      onState: () => {},
      onEnd: () => {},
    });

    // Place fighters within AOE cast range (420px) on side-view floor
    const w = room.getWorldForTest();
    w.fighters.coder1.x = 380;
    w.fighters.coder1.y = 555;
    w.fighters.coder2.x = 600;
    w.fighters.coder2.y = 555;
    const startHp = w.fighters.coder2.hp;

    room.setInput("coder1", { seq: 1, moveX: 0, moveY: 0, aimX: 600, aimY: 526, castSlot: 0 });
    await room.stepTick(DT);
    room.setInput("coder1", { seq: 2, moveX: 0, moveY: 0, aimX: 600, aimY: 526, castSlot: null });

    for (let i = 0; i < 120; i++) {
      await room.stepTick(DT);
    }
    const dmg = startHp - w.fighters.coder2.hp;
    assert.ok(Math.abs(dmg - 40) < 0.05, `Expected total pulse damage 40, got ${dmg}`);
    assert.equal(onHitCalls, 1, "onHit should fire only once per target per AoE zone");
  });

  it("enforces CPU Overload stun even when stunImmunityTimer is active and cancels cast", async () => {
    const f1 = makeSummary({
      skills: [
        defineSkill({
          name: "SlowCast",
          type: "PROJECTILE",
          color: "#38bdf8",
          damage: 30,
          speed: 500,
          radius: 12,
          maxDuration: 1.5,
          hooks: { onCast: () => {} },
        }),
        defineSkill({ name: "S1", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S2", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S3", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
      ],
    });
    const room = new GameRoom({
      matchId: "m_ov",
      mode: "PVP",
      fighters: { coder1: f1, coder2: makeSummary() },
      runners: {
        coder1: makeFakeRunner(() => ({
          timedOut: true,
          runtimeError: "timeout",
          totalDurationMs: 6,
          results: [],
        })),
      },
      onState: () => {},
      onEnd: () => {},
    });

    const w = room.getWorldForTest();
    w.fighters.coder1.stunImmunityTimer = 2.0; // must NOT block CPU overload!
    room.setInput("coder1", { seq: 1, moveX: 0, moveY: 0, aimX: 800, aimY: 360, castSlot: 0 });
    await room.stepTick(DT);
    room.setInput("coder1", { seq: 2, moveX: 0, moveY: 0, aimX: 800, aimY: 360, castSlot: null });

    // Advance through castTime so onCast runs and triggers timeout
    for (let i = 0; i < 30; i++) {
      await room.stepTick(DT);
      if (w.fighters.coder1.overloadStunTimer > 0) break;
    }
    assert.ok(w.fighters.coder1.overloadStunTimer > 1.5);
    assert.equal(w.fighters.coder1.castTimer, 0);
    assert.equal(w.fighters.coder1.stats.cpuOverloads, 1);
  });

  it("hits enemy summon without firing onHit or adding marks to enemy fighter", async () => {
    let onHitFired = false;
    const f1 = makeSummary({
      skills: [
        defineSkill({
          name: "MarkShot",
          type: "PROJECTILE",
          color: "#38bdf8",
          damage: 35,
          speed: 700,
          radius: 12,
          maxDuration: 1.5,
          hooks: { onHit: () => {} },
        }),
        defineSkill({ name: "S1", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S2", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
        defineSkill({ name: "S3", type: "SHIELD", color: "#ffffff", absorb: 40, duration: 2 }),
      ],
    });
    const room = new GameRoom({
      matchId: "m_sum",
      mode: "PVP",
      fighters: { coder1: f1, coder2: makeSummary() },
      runners: {
        coder1: makeFakeRunner((req) => {
          if (req.invocations.some((i) => i.hookType === "onHit")) onHitFired = true;
          return {
            timedOut: false,
            totalDurationMs: 0.1,
            results: req.invocations.map((i) => ({
              hookId: i.hookId,
              commands: [{ type: "addMark", tag: "hunt", durationSec: 3 }],
            })),
          };
        }),
      },
      onState: () => {},
      onEnd: () => {},
    });

    const w = room.getWorldForTest();
    w.summons.push({
      id: "sum_1",
      ownerSlot: "coder2",
      slot: 3,
      castId: "sc1",
      x: 320,
      y: 360,
      radius: 14,
      color: "#34d399",
      hp: 30,
      maxHp: 30,
      damage: 10,
      speed: 0,
      age: 0,
      maxDuration: 10,
      attackCooldown: 1,
      knockbackVx: 0,
      knockbackVy: 0,
      knockbackTimer: 0,
      effects: [],
      hasOnHit: false,
    });
    w.projectiles.push({
      id: "proj_1",
      ownerSlot: "coder1",
      slot: 0,
      castId: "pc1",
      x: 300,
      y: 360,
      z: 0,
      vx: 700,
      vy: 0,
      angle: 0,
      speed: 700,
      radius: 12,
      damage: 35,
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
    });

    await room.stepTick(DT);
    assert.equal(w.summons.length, 0, "Summon should be destroyed by 35 damage");
    assert.equal(onHitFired, false, "Hitting a summon must NOT trigger onHit");
    assert.equal(w.fighters.coder2.marks.size, 0, "Hitting a summon must NOT mark enemy fighter");
  });

  it("handles ON_LOW_HP latch, Sudden Death ignoring shield, Dummy respawn, and KO", async () => {
    let endPayload: MatchEndPayload | null = null;
    const room = new GameRoom({
      matchId: "m_sd",
      mode: "PVP",
      fighters: {
        coder1: makeSummary({ hp: 25 }),
        coder2: makeSummary({ hp: 25 }),
      },
      runners: {},
      onState: () => {},
      onEnd: (p) => {
        endPayload = p;
      },
    });
    const w = room.getWorldForTest();
    const f1 = w.fighters.coder1;
    // Drop below 35% HP -> triggers heal once (25 HP -> 85 HP)
    f1.hp = 60; // 60/200 = 30%
    await room.stepTick(DT);
    assert.equal(f1.hp, 85); // 85/200 = 42.5%
    assert.equal(f1.lowHpArmed, false);
    // Next tick sees hp >= 40% and re-arms latch
    await room.stepTick(DT);
    assert.equal(f1.lowHpArmed, true);

    // Put fighter outside Sudden Death ring with shield -> HP must drop directly!
    f1.hp = 100;
    f1.shields = [{ amount: 80, remaining: 5 }];
    f1.x = 40;
    f1.y = 40;
    room.setTimeRemainingForTest(10);
    await room.stepTick(1.0);
    assert.ok(f1.hp < 95, `Sudden Death should bypass shield: hp=${f1.hp}`);
    assert.equal(f1.shields[0]?.amount, 80);

    // Trigger KO
    w.fighters.coder2.hp = 0;
    await room.stepTick(DT);
    assert.ok(endPayload !== null);
    assert.equal((endPayload as MatchEndPayload).winner, "coder1");
    assert.equal((endPayload as MatchEndPayload).reason, "KO");

    // Practice dummy respawn test
    const practice = new GameRoom({
      matchId: "m_prac",
      mode: "PRACTICE",
      fighters: { coder1: makeSummary(), coder2: makeSummary() },
      runners: {},
      dummyMoving: true,
      onState: () => {},
      onEnd: () => {},
    });
    const pw = practice.getWorldForTest();
    pw.fighters.coder2.hp = 0;
    for (let i = 0; i < 200; i++) {
      await practice.stepTick(DT);
    }
    assert.equal(pw.fighters.coder2.hp, pw.fighters.coder2.maxHp);
  });

  it("latches castSlot when a follow-up null input arrives before the next tick", async () => {
    const room = new GameRoom({
      matchId: "m_latch",
      mode: "PVP",
      fighters: { coder1: makeSummary(), coder2: makeSummary() },
      runners: {},
      onState: () => {},
      onEnd: () => {},
    });
    const w = room.getWorldForTest();
    const startMana = w.fighters.coder1.mana;

    // Two inputs before a single stepTick(): castSlot 0 then null
    room.setInput("coder1", { seq: 1, moveX: 0, moveY: 0, aimX: 800, aimY: 360, castSlot: 0 });
    room.setInput("coder1", { seq: 2, moveX: 0, moveY: 0, aimX: 800, aimY: 360, castSlot: null });
    await room.stepTick(DT);

    assert.ok(w.fighters.coder1.mana < startMana, "Latched castSlot 0 must still fire");
  });

  it("supports side-view double jump onto platforms, drop-through, and +15% high-ground bonus", async () => {
    const room = new GameRoom({
      matchId: "m_jump",
      mode: "PVP",
      fighters: { coder1: makeSummary({ hp: 40 }), coder2: makeSummary({ hp: 40 }) },
      runners: {},
      onState: () => {},
      onEnd: () => {},
    });
    const w = room.getWorldForTest();
    // Place coder1 on ground directly beneath left Tier 1 platform lt1 (x: 215..375, y: 440)
    w.fighters.coder1.x = 290;
    w.fighters.coder1.y = 555;
    w.fighters.coder1.grounded = true;
    w.fighters.coder1.jumpsRemaining = 2;

    // Jump up onto lt1
    room.setInput("coder1", { seq: 1, moveX: 0, moveY: 0, aimX: 500, aimY: 400, castSlot: null, jump: true });
    for (let i = 0; i < 45; i++) {
      await room.stepTick(DT);
      if (i === 0) {
        room.setInput("coder1", { seq: 2, moveX: 0, moveY: 0, aimX: 500, aimY: 400, castSlot: null, jump: false });
      }
    }
    assert.equal(w.fighters.coder1.elevation, 1, "Should land on Tier 1 stone platform lt1 (y=440)");
    assert.equal(w.fighters.coder1.y, 440);

    // Double jump up onto Tier 2 platform lt2 (y=315)
    room.setInput("coder1", { seq: 3, moveX: 0, moveY: 0, aimX: 500, aimY: 280, castSlot: null, jump: true });
    for (let i = 0; i < 45; i++) {
      await room.stepTick(DT);
      if (i === 0) {
        room.setInput("coder1", { seq: 4, moveX: 0, moveY: 0, aimX: 500, aimY: 280, castSlot: null, jump: false });
      }
    }
    assert.equal(w.fighters.coder1.elevation, 2, "Should land on Tier 2 stone platform lt2 (y=315)");

    // Drop through platform with ArrowDown (moveY: 1)
    room.setInput("coder1", { seq: 5, moveX: 0, moveY: 1, aimX: 500, aimY: 500, castSlot: null, jump: false });
    await room.stepTick(DT);
    assert.equal(w.fighters.coder1.grounded, false, "Holding down should drop through one-way platform");

    // High-ground projectile (elevation 3 -> target elevation 0) deals +15% damage (20 -> 23)
    w.fighters.coder2.x = 400;
    w.fighters.coder2.y = 555;
    w.fighters.coder2.elevation = 0;
    w.fighters.coder2.hp = 200;
    w.projectiles.push({
      id: "hg_proj",
      ownerSlot: "coder1",
      slot: 0,
      castId: "hg1",
      x: 390,
      y: 526,
      z: 3, // shooter elevation tier 3
      vx: 600,
      vy: 0,
      angle: 0,
      speed: 600,
      radius: 10,
      damage: 20,
      color: "#38bdf8",
      age: 0,
      maxDuration: 1.5,
      homing: false,
      piercing: false,
      wallPass: false,
      splitCount: 0,
      hasHooks: false,
      effects: [],
      hitTargets: new Set(),
    });
    await room.stepTick(DT);
    assert.ok(Math.abs(200 - w.fighters.coder2.hp - 23) < 0.1, "Expected 23 high-ground damage (+15%)");
  });

  it("supports SHIELD skill with direct heal and 3s stealth duration", async () => {
    const f1 = makeSummary({
      hp: 40,
      skills: [
        defineSkill({
          name: "Heal",
          type: "SHIELD",
          color: "#4ade80",
          absorb: 20,
          heal: 55,
          duration: 2.0,
        }),
        defineSkill({
          name: "Stealth",
          type: "SHIELD",
          color: "#a7f3d0",
          absorb: 25,
          duration: 3.0,
          stealthDuration: 3.0,
        }),
        defineSkill({ name: "S2", type: "SHIELD", color: "#ffffff", absorb: 20, duration: 2 }),
        defineSkill({ name: "S3", type: "SHIELD", color: "#ffffff", absorb: 20, duration: 2 }),
      ],
    });
    const room = new GameRoom({
      matchId: "m_sylph",
      mode: "PVP",
      fighters: { coder1: f1, coder2: makeSummary({ hp: 40 }) },
      runners: {},
      onState: () => {},
      onEnd: () => {},
    });
    const w = room.getWorldForTest();
    w.fighters.coder1.hp = 100;
    room.setInput("coder1", { seq: 1, moveX: 0, moveY: 0, aimX: 500, aimY: 500, castSlot: 0 });
    await room.stepTick(DT);
    assert.equal(w.fighters.coder1.hp, 155, "Heal skill should restore 55 HP immediately");

    room.setInput("coder1", { seq: 2, moveX: 0, moveY: 0, aimX: 500, aimY: 500, castSlot: 1 });
    await room.stepTick(DT);
    assert.equal(room.getRenderState().fighters.coder1.stealth, true);
    assert.ok(w.fighters.coder1.stealthTimer > 2.9);
  });
});
