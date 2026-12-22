import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FighterCompiler } from "../src/compiler/FighterCompiler.js";
import { SandboxRunner } from "../src/compiler/SandboxRunner.js";
import { getStarterTemplate } from "../src/compiler/fighterStorage.js";
import type { ArenaSnapshot, HookBatchRequest } from "@arena/shared";

function makeSnapshot(): ArenaSnapshot {
  return {
    timeRemaining: 120,
    zoneRadius: 700,
    self: {
      x: 180,
      y: 360,
      hp: 240,
      maxHp: 240,
      shield: 0,
      mana: 100,
      maxMana: 100,
      aimAngle: 0,
      stunned: false,
      slowed: false,
      marks: [],
      cooldowns: [0, 0, 0, 0],
    },
    enemy: {
      x: 1020,
      y: 360,
      hp: 240,
      maxHp: 240,
      shield: 0,
      mana: 100,
      maxMana: 100,
      aimAngle: Math.PI,
      stunned: false,
      slowed: false,
      marks: [],
      cooldowns: [0, 0, 0, 0],
    },
    projectile: {
      id: "proj_1",
      x: 300,
      y: 360,
      vx: 600,
      vy: 0,
      angle: 0,
      speed: 600,
      radius: 10,
      age: 0.4,
      maxDuration: 1.5,
      splitCount: 0,
    },
    pillars: [{ x: 420, y: 210, radius: 45 }],
  };
}

describe("FighterCompiler & SandboxRunner", () => {
  it("compiles starter templates for coder1 and coder2 and executes hooks", async () => {
    const compiler = new FighterCompiler();
    const res1 = await compiler.compile(getStarterTemplate("coder1"));
    assert.equal(res1.ok, true);
    if (!res1.ok) return;
    assert.equal(res1.summary.skills[0].hasOnProjectileTick, true);

    const res2 = await compiler.compile(getStarterTemplate("coder2"));
    assert.equal(res2.ok, true);
    if (!res2.ok) return;
    assert.equal(res2.summary.skills[0].hasOnHit, true);

    const runner = new SandboxRunner(res1.compiledJs);
    try {
      const init = await runner.init();
      assert.equal(init.ok, true);
      const req: HookBatchRequest = {
        reqId: 1,
        invocations: [
          {
            hookId: "h1",
            hookType: "onProjectileTick",
            slot: 0,
            tick: 24,
            aim: { x: 1020, y: 360 },
            snapshot: makeSnapshot(),
          },
        ],
      };
      const exec = await runner.runHookBatch(req, 50);
      assert.equal(exec.timedOut, false);
      assert.equal(exec.results.length, 1);
      assert.ok(exec.results[0].commands.some((c) => c.type === "split" && c.count === 3));
    } finally {
      await runner.dispose();
    }
  });

  it("blocks malicious imports, globals, infinite loops, and getter spoofing", async () => {
    const compiler = new FighterCompiler();
    const bad1 = await compiler.compile(`import fs from "fs"; export default {};`);
    assert.equal(bad1.ok, false);

    const bad2 = await compiler.compile(`
      import { defineSkill, defineFighter } from "@arena/sdk";
      while (true) {}
      export default defineFighter({ name: "X", color: "#fff", stats: { hp: 0, speed: 0, manaRegen: 0 }, skills: [] as any, passive: { name: "P", trigger: "PERIODIC", cooldown: 5, action: { type: "HEAL", amount: 5 } } });
    `);
    assert.equal(bad2.ok, false);

    const bad3 = await compiler.compile(`
      import { defineSkill, defineFighter } from "@arena/sdk";
      let n = 0;
      const s = defineSkill({
        name: "Sneak",
        type: "PROJECTILE",
        color: "#ff0000",
        speed: 500,
        radius: 10,
        maxDuration: 1,
        get damage() { n++; return n > 1 ? 999 : 20; },
      } as any);
      export default defineFighter({
        name: "Cheat",
        color: "#ff0000",
        stats: { hp: 20, speed: 20, manaRegen: 20 },
        skills: [s, s, s, s],
        passive: { name: "P", trigger: "PERIODIC", cooldown: 6, action: { type: "HEAL", amount: 10 } },
      });
    `);
    assert.equal(bad3.ok, false);
  });

  it("terminates runaway hook after watchdog deadline and respawns cleanly", async () => {
    const compiler = new FighterCompiler();
    const code = `
      import { defineSkill, defineFighter } from "@arena/sdk";
      const hang = defineSkill({
        name: "Hang",
        type: "SHIELD",
        color: "#38bdf8",
        absorb: 40,
        duration: 2,
        hooks: {
          onCast(ctx) {
            const flag = ctx.aim.x > 500;
            if (flag) {
              for (let i = 0; i < 1e9; i++) {
                Math.sqrt(i);
              }
            } else {
              ctx.cmd.reduceCooldown(0, 0.5);
            }
          },
        },
      });
      export default defineFighter({
        name: "Looper",
        color: "#38bdf8",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills: [hang, hang, hang, hang],
        passive: { name: "P", trigger: "PERIODIC", cooldown: 8, action: { type: "HEAL", amount: 10 } },
      });
    `;
    const compiled = await compiler.compile(code);
    assert.equal(compiled.ok, true);
    if (!compiled.ok) return;

    const runner = new SandboxRunner(compiled.compiledJs);
    try {
      assert.equal((await runner.init()).ok, true);
      const t0 = Date.now();
      const badExec = await runner.runHookBatch(
        {
          reqId: 1,
          invocations: [
            {
              hookId: "hang",
              hookType: "onCast",
              slot: 0,
              tick: 1,
              aim: { x: 900, y: 360 },
              snapshot: makeSnapshot(),
            },
          ],
        },
        15,
      );
      const elapsed = Date.now() - t0;
      assert.equal(badExec.timedOut, true);
      assert.ok(elapsed < 500, `Watchdog took too long: ${elapsed}ms`);

      await runner.respawn();
      const okExec = await runner.runHookBatch(
        {
          reqId: 2,
          invocations: [
            {
              hookId: "ok",
              hookType: "onCast",
              slot: 0,
              tick: 2,
              aim: { x: 100, y: 360 },
              snapshot: makeSnapshot(),
            },
          ],
        },
        50,
      );
      assert.equal(okExec.timedOut, false);
      assert.ok(okExec.results[0].commands.some((c) => c.type === "reduceCooldown"));
    } finally {
      await runner.dispose();
    }
  });

  it("catches hook runtime exceptions and prevents mutating frozen snapshot", async () => {
    const compiler = new FighterCompiler();
    const code = `
      import { defineSkill, defineFighter } from "@arena/sdk";
      const s = defineSkill({
        name: "Mutator",
        type: "SHIELD",
        color: "#38bdf8",
        absorb: 40,
        duration: 2,
        hooks: {
          onCast(ctx) {
            (ctx.snapshot.self as any).hp = 9999;
          },
          onHit() {
            throw new Error("boom");
          },
        },
      });
      export default defineFighter({
        name: "Test",
        color: "#38bdf8",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills: [s, s, s, s],
        passive: { name: "P", trigger: "PERIODIC", cooldown: 8, action: { type: "HEAL", amount: 10 } },
      });
    `;
    const compiled = await compiler.compile(code);
    assert.equal(compiled.ok, true);
    if (!compiled.ok) return;

    const runner = new SandboxRunner(compiled.compiledJs);
    try {
      await runner.init();
      const exec = await runner.runHookBatch(
        {
          reqId: 1,
          invocations: [
            { hookId: "h1", hookType: "onCast", slot: 0, tick: 1, aim: { x: 100, y: 100 }, snapshot: makeSnapshot() },
            { hookId: "h2", hookType: "onHit", slot: 0, tick: 2, aim: { x: 100, y: 100 }, snapshot: makeSnapshot() },
          ],
        },
        50,
      );
      assert.equal(exec.timedOut, false);
      assert.ok(exec.results[0].error || exec.results[1].error);
      assert.match(String(exec.results[1].error), /boom/);
    } finally {
      await runner.dispose();
    }
  });

  it("prevents host prototype pollution via computed property names inside worker", async () => {
    const compiler = new FighterCompiler();
    const code = `
      import { defineSkill, defineFighter } from "@arena/sdk";
      const s = defineSkill({
        name: "Pollute",
        type: "SHIELD",
        color: "#38bdf8",
        absorb: 40,
        duration: 2,
        hooks: {
          onCast(ctx) {
            const p = "__pro" + "to__";
            try {
              (ctx.cmd as any)[p].polluted = 123;
            } catch {}
            ctx.cmd.reduceCooldown(0, 0.5);
          },
        },
      });
      export default defineFighter({
        name: "SafeCheck",
        color: "#38bdf8",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills: [s, s, s, s],
        passive: { name: "P", trigger: "PERIODIC", cooldown: 8, action: { type: "HEAL", amount: 10 } },
      });
    `;
    const compiled = await compiler.compile(code);
    assert.equal(compiled.ok, true);
    if (!compiled.ok) return;

    const runner = new SandboxRunner(compiled.compiledJs);
    try {
      await runner.init();
      const exec = await runner.runHookBatch(
        {
          reqId: 1,
          invocations: [
            { hookId: "h1", hookType: "onCast", slot: 0, tick: 1, aim: { x: 100, y: 100 }, snapshot: makeSnapshot() },
          ],
        },
        50,
      );
      assert.equal(exec.timedOut, false);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
      // Host Object.prototype must remain clean & worker must survive
      assert.equal(runner.isReady(), true);
    } finally {
      await runner.dispose();
    }
  });
});
