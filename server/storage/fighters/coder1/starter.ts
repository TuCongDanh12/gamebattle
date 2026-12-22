import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu chuẩn Coder 1 (Pháp sư kiểm soát) — bạn có thể tự sửa hoặc tạo nhiều nhân vật mới!
const arcaneBolt = defineSkill({
  name: "Arcane Bolt",
  type: "PROJECTILE",
  color: "#38bdf8",
  damage: 24,
  speed: 620,
  radius: 10,
  maxDuration: 1.5,
  hooks: {
    onProjectileTick(ctx) {
      const p = ctx.snapshot.projectile;
      if (!p) return;
      // Sau 0.35s tự tách làm 3 tia nhỏ để phủ góc rộng
      if (p.age >= 0.35 && p.splitCount === 0) {
        ctx.cmd.split(3);
        ctx.cmd.spawnVfx({ x: p.x, y: p.y, radius: 24, color: "#38bdf8", duration: 0.2, kind: "ring" });
      } else {
        ctx.cmd.steerTowards(ctx.snapshot.enemy);
      }
    },
  },
});

const starfall = defineSkill({
  name: "Starfall",
  type: "AOE_ZONE",
  color: "#a78bfa",
  damage: 42,
  radius: 90,
  delay: 0.65,
  duration: 0.1,
  effects: [{ type: "SLOW", ratio: 0.3, duration: 1.6 }],
});

const phaseStep = defineSkill({
  name: "Phase Step",
  type: "DASH",
  color: "#22d3ee",
  distance: 185,
  iFrameDuration: 0.2,
  damage: 10,
});

const manaShield = defineSkill({
  name: "Mana Shield",
  type: "SHIELD",
  color: "#e2e8f0",
  absorb: 65,
  duration: 2.8,
});

export default defineFighter({
  name: "Arcane Weaver",
  color: "#38bdf8",
  stats: { hp: 35, speed: 35, manaRegen: 30 },
  skills: [arcaneBolt, starfall, phaseStep, manaShield],
  passive: {
    name: "Mana Flow",
    trigger: "PERIODIC",
    cooldown: 8,
    action: { type: "MANA_RESTORE", amount: 16 },
  },
});
