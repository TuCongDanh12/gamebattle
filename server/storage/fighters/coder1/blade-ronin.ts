import { defineSkill, defineFighter } from "@arena/sdk";

// Nhân vật cận chiến #3 của Coder 1 — Kiếm sĩ Blade Ronin (nhanh, chém áp sát, hồi máu hút huyết)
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
