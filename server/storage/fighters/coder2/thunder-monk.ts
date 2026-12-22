import { defineSkill, defineFighter } from "@arena/sdk";

// Nhân vật cận chiến #3 của Coder 2 — Võ sĩ sét Thunder Monk (áp sát choáng, bùng nổ cận chiến)
const thunderStep = defineSkill({
  name: "Thunder Step",
  type: "DASH",
  color: "#f59e0b",
  distance: 230,
  iFrameDuration: 0.16,
  damage: 28,
  effects: [{ type: "STUN", duration: 0.5 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.addMark("static", 3.5);
      ctx.cmd.spawnVfx({ x: ctx.snapshot.enemy.x, y: ctx.snapshot.enemy.y, radius: 36, color: "#fbbf24", duration: 0.22, kind: "ring" });
    },
  },
});

const palmQuake = defineSkill({
  name: "Palm Quake",
  type: "AOE_ZONE",
  color: "#fbbf24",
  damage: 54,
  radius: 100,
  delay: 0.35,
  duration: 0.1,
  effects: [{ type: "KNOCKBACK", force: 240 }],
  hooks: {
    onHit(ctx) {
      ctx.cmd.consumeMark("static", "BONUS_DAMAGE");
    },
  },
});

const lightningTrap = defineSkill({
  name: "Volt Seal",
  type: "TRAP",
  color: "#facc15",
  damage: 36,
  radius: 50,
  maxActive: 2,
  duration: 12,
  effects: [{ type: "STUN", duration: 0.6 }],
});

const chiBarrier = defineSkill({
  name: "Chi Barrier",
  type: "SHIELD",
  color: "#fde68a",
  absorb: 80,
  duration: 2.5,
});

export default defineFighter({
  name: "Thunder Monk",
  color: "#f59e0b",
  stats: { hp: 48, speed: 34, manaRegen: 18 },
  skills: [thunderStep, palmQuake, lightningTrap, chiBarrier],
  passive: {
    name: "Static Rush",
    trigger: "ON_SKILL_CAST",
    cooldown: 6,
    action: { type: "SPEED_BOOST", ratio: 0.25, duration: 2.0 },
  },
});
