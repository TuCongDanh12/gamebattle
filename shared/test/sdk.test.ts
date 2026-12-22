import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  defineSkill,
  defineFighter,
  isVerifiedSkill,
  isVerifiedFighter,
  extractFighterSummary,
  auditFighterSource,
  type SkillInput,
  type FighterInput,
} from "../index.js";

function makeValidSkills(): [
  ReturnType<typeof defineSkill>,
  ReturnType<typeof defineSkill>,
  ReturnType<typeof defineSkill>,
  ReturnType<typeof defineSkill>,
] {
  const s0 = defineSkill({
    name: "Fireball",
    type: "PROJECTILE",
    color: "#f97316",
    damage: 30,
    speed: 600,
    radius: 12,
    maxDuration: 1.5,
  });
  const s1 = defineSkill({
    name: "Meteor",
    type: "AOE_ZONE",
    color: "#ef4444",
    damage: 50,
    radius: 90,
    delay: 0.6,
    duration: 0.1,
  });
  const s2 = defineSkill({
    name: "Blink",
    type: "DASH",
    color: "#38bdf8",
    distance: 180,
    iFrameDuration: 0.2,
    damage: 10,
  });
  const s3 = defineSkill({
    name: "Aegis",
    type: "SHIELD",
    color: "#a78bfa",
    absorb: 60,
    duration: 3.0,
  });
  return [s0, s1, s2, s3];
}

describe("shared/sdk defineSkill", () => {
  it("validates all 6 skill types and computes costs within bounds", () => {
    const projectile = defineSkill({
      name: "Bolt",
      type: "PROJECTILE",
      color: "#38bdf8",
      damage: 25,
      speed: 550,
      radius: 10,
      maxDuration: 1.4,
      homing: true,
      piercing: true,
      wallPass: false,
      effects: [{ type: "SLOW", ratio: 0.3, duration: 1.5 }],
      hooks: {
        onProjectileTick: () => {},
      },
    });
    assert.equal(isVerifiedSkill(projectile), true);
    assert.ok(projectile.cost.mana >= 8 && projectile.cost.mana <= 65);
    assert.ok(projectile.cost.cooldown >= 1.0 && projectile.cost.cooldown <= 12.0);
    assert.ok(projectile.cost.castTime >= 0.03 && projectile.cost.castTime <= 0.14);
    // Verify exact formula from spec Section 4.3
    const basePower =
      25 * 0.9 + (550 / 900) * 10 + (10 / 22) * 8 + 1.4 * 4 + 12 + 10 + 0;
    const effPower = 0.3 * 1.5 * 14;
    const hookPower = 4;
    const expectedScore = Math.round(Math.max(10, basePower + effPower + hookPower) * 10) / 10;
    assert.equal(projectile.cost.powerScore, expectedScore);
    assert.equal(projectile.cost.mana, Math.min(65, Math.max(8, Math.round(8 + expectedScore * 0.42))));

    const aoe = defineSkill({
      name: "Blast",
      type: "AOE_ZONE",
      color: "#ef4444",
      damage: 45,
      radius: 80,
      delay: 0.5,
      duration: 1.0,
    });
    const dash = defineSkill({
      name: "Dash",
      type: "DASH",
      color: "#22d3ee",
      distance: 160,
      iFrameDuration: 0.25,
      damage: 15,
    });
    const shield = defineSkill({
      name: "Guard",
      type: "SHIELD",
      color: "#e2e8f0",
      absorb: 70,
      duration: 2.5,
    });
    const trap = defineSkill({
      name: "Mine",
      type: "TRAP",
      color: "#facc15",
      damage: 40,
      radius: 45,
      maxActive: 2,
      duration: 10,
    });
    const summon = defineSkill({
      name: "Drone",
      type: "SUMMON",
      color: "#34d399",
      damage: 12,
      hp: 50,
      speed: 170,
      duration: 8,
      maxActive: 1,
    });
    for (const sk of [aoe, dash, shield, trap, summon]) {
      assert.equal(isVerifiedSkill(sk), true);
      assert.ok(sk.cost.mana >= 8 && sk.cost.mana <= 65);
      assert.ok(sk.cost.cooldown >= 1.0 && sk.cost.cooldown <= 12.0);
    }
  });

  it("rejects hard cap violations and invalid effects", () => {
    assert.throws(() =>
      defineSkill({
        name: "OP",
        type: "PROJECTILE",
        color: "#ffffff",
        damage: 999,
        speed: 500,
        radius: 10,
        maxDuration: 1,
      }),
    );
    assert.throws(() =>
      defineSkill({
        name: "OPDash",
        type: "DASH",
        color: "#ffffff",
        distance: 150,
        iFrameDuration: 5,
        damage: 0,
      }),
    );
    assert.throws(() =>
      defineSkill({
        name: "TooManyEffects",
        type: "PROJECTILE",
        color: "#ffffff",
        damage: 20,
        speed: 500,
        radius: 10,
        maxDuration: 1,
        effects: [
          { type: "SLOW", ratio: 0.2, duration: 1 },
          { type: "STUN", duration: 0.3 },
          { type: "KNOCKBACK", force: 100 },
        ],
      }),
    );
    assert.throws(() =>
      defineSkill({
        name: "DupEffects",
        type: "PROJECTILE",
        color: "#ffffff",
        damage: 20,
        speed: 500,
        radius: 10,
        maxDuration: 1,
        effects: [
          { type: "SLOW", ratio: 0.2, duration: 1 },
          { type: "SLOW", ratio: 0.3, duration: 1 },
        ],
      }),
    );
    assert.throws(() =>
      defineSkill({
        name: "ShieldLifesteal",
        type: "SHIELD",
        color: "#ffffff",
        absorb: 50,
        duration: 2,
        effects: [{ type: "LIFESTEAL", ratio: 0.2 }],
      }),
    );
  });

  it("rejects accessor getter spoofing (get damage())", () => {
    let reads = 0;
    const tricky = {
      name: "Sneaky",
      type: "PROJECTILE",
      color: "#ff00ff",
      speed: 500,
      radius: 10,
      maxDuration: 1,
      get damage() {
        reads += 1;
        return reads > 1 ? 999 : 20;
      },
    } as unknown as SkillInput;
    assert.throws(() => defineSkill(tricky), /getter|accessor/i);
  });
});

describe("shared/sdk defineFighter & summary", () => {
  it("accepts a valid fighter and extracts a clean JSON summary", () => {
    const fighter = defineFighter({
      name: "Pyro",
      color: "#38bdf8",
      stats: { hp: 40, speed: 30, manaRegen: 30 },
      skills: makeValidSkills(),
      passive: {
        name: "Flow",
        trigger: "PERIODIC",
        cooldown: 8,
        action: { type: "MANA_RESTORE", amount: 15 },
      },
    });
    assert.equal(isVerifiedFighter(fighter), true);
    const summary = extractFighterSummary(fighter);
    assert.equal(summary.derivedStats.maxHp, 100 + 40 * 4);
    assert.equal(summary.derivedStats.maxMana, 100);
    assert.equal(summary.derivedStats.moveSpeed, 200 + 30 * 2.2);
    assert.equal(summary.derivedStats.manaRegen, 6 + 30 * 0.25);
    assert.equal(summary.skills.length, 4);
    assert.equal(summary.skills[0].hasOnCast, false);

    // Cloned plain object must NOT pass verification
    const cloned = JSON.parse(JSON.stringify(fighter));
    assert.equal(isVerifiedFighter(cloned), false);
    assert.equal(isVerifiedSkill(cloned.skills[0]), false);
  });

  it("rejects budget overflow, per-stat > 70, invalid passive combos, and raw skills", () => {
    const skills = makeValidSkills();
    assert.throws(() =>
      defineFighter({
        name: "Over",
        color: "#ffffff",
        stats: { hp: 60, speed: 30, manaRegen: 30 },
        skills,
        passive: { name: "P", trigger: "ON_HIT", cooldown: 5, action: { type: "HEAL", amount: 10 } },
      }),
    );
    assert.throws(() =>
      defineFighter({
        name: "Extreme",
        color: "#ffffff",
        stats: { hp: 80, speed: 10, manaRegen: 10 },
        skills,
        passive: { name: "P", trigger: "ON_HIT", cooldown: 5, action: { type: "HEAL", amount: 10 } },
      }),
    );
    assert.throws(() =>
      defineFighter({
        name: "BadPassive",
        color: "#ffffff",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills,
        passive: {
          name: "P",
          trigger: "PERIODIC",
          cooldown: 8,
          action: { type: "BONUS_DAMAGE", amount: 15 },
        },
      }),
    );
    assert.throws(() =>
      defineFighter({
        name: "FastPeriodic",
        color: "#ffffff",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills,
        passive: {
          name: "P",
          trigger: "PERIODIC",
          cooldown: 3,
          action: { type: "HEAL", amount: 10 },
        },
      }),
    );
    assert.throws(() =>
      defineFighter({
        name: "RawSkill",
        color: "#ffffff",
        stats: { hp: 30, speed: 30, manaRegen: 30 },
        skills: [
          { name: "Fake", type: "SHIELD", color: "#fff", absorb: 50, duration: 2 },
          skills[1],
          skills[2],
          skills[3],
        ] as unknown as FighterInput["skills"],
        passive: { name: "P", trigger: "ON_HIT", cooldown: 5, action: { type: "HEAL", amount: 10 } },
      }),
    );
  });
});

describe("shared/sdk auditFighterSource", () => {
  it("allows valid code even when forbidden words appear only inside comments", () => {
    const code = `
      // Not actually using process or require or eval or while(true)
      /* window.document globalThis setTimeout */
      import { defineSkill, defineFighter } from "@arena/sdk";
      const s = defineSkill({ name: "A", type: "SHIELD", color: "#38bdf8", absorb: 50, duration: 2 });
      export default defineFighter({
        name: "Safe",
        color: "#38bdf8",
        stats: { hp: 40, speed: 30, manaRegen: 30 },
        skills: [s, s, s, s],
        passive: { name: "P", trigger: "PERIODIC", cooldown: 8, action: { type: "HEAL", amount: 10 } },
      });
    `;
    const res = auditFighterSource(code, "@arena/sdk");
    assert.equal(res.ok, true);
    assert.equal(res.errors.length, 0);
  });

  it("blocks forbidden imports, globals, loops, oversized code, and missing default export", () => {
    const badSamples = [
      `import fs from "fs"; export default {};`,
      `import { defineFighter } from "@arena/sdk"; const x = import("os"); export default x;`,
      `import { defineFighter } from "@arena/sdk"; export { foo } from "./other"; export default 1;`,
      `import { defineFighter } from "@arena/sdk"; process.exit(1); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; const r = require("fs"); export default r;`,
      `import { defineFighter } from "@arena/sdk"; globalThis.x = 1; export default 1;`,
      `import { defineFighter } from "@arena/sdk"; eval("1"); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; new Function("return 1"); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; new Proxy({}, {}); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; Reflect.get({}, "a"); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; ({}).__proto__ = null; export default 1;`,
      `import { defineFighter } from "@arena/sdk"; Object.getPrototypeOf({}); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; Object.setPrototypeOf({}, null); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; setTimeout(() => {}, 1); export default 1;`,
      `import { defineFighter } from "@arena/sdk"; while (true) {} export default 1;`,
      `import { defineFighter } from "@arena/sdk"; for (;;) {} export default 1;`,
      `import { defineFighter } from "@arena/sdk"; const a = 1;`,
      `import { defineFighter } from "@arena/sdk"; export default 1; // ${"a".repeat(33000)}`,
    ];
    for (const sample of badSamples) {
      const res = auditFighterSource(sample, "@arena/sdk");
      assert.equal(res.ok, false, `Expected sample to fail: ${sample.slice(0, 80)}`);
      assert.ok(res.errors.length > 0);
    }
  });
});
