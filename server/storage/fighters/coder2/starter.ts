import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu chuẩn Coder 2 (Sát thủ dấu ấn) — bạn có thể tự sửa hoặc tạo nhiều nhân vật mới!
const markKnife = defineSkill({
  name: "Mark Knife",
  type: "PROJECTILE",
  color: "#fb7185",
  damage: 22,
  speed: 740,
  radius: 9,
  maxDuration: 1.2,
  hooks: {
    onHit(ctx) {
      ctx.cmd.addMark("hunt", 3.5);
      ctx.cmd.spawnVfx({ x: ctx.snapshot.enemy.x, y: ctx.snapshot.enemy.y, radius: 22, color: "#fb7185", duration: 0.22, kind: "hit" });
    },
  },
});

const crimsonDash = defineSkill({
  name: "Crimson Dash",
  type: "DASH",
  color: "#f43f5e",
  distance: 210,
  iFrameDuration: 0.18,
  damage: 22,
  hooks: {
    onHit(ctx) {
      ctx.cmd.consumeMark("hunt", "BONUS_DAMAGE");
      ctx.cmd.reduceCooldown(0, 1.0);
    },
  },
});

const shockTrap = defineSkill({
  name: "Shock Trap",
  type: "TRAP",
  color: "#fbbf24",
  damage: 34,
  radius: 45,
  maxActive: 2,
  duration: 12,
  effects: [{ type: "STUN", duration: 0.6 }],
});

const shadowBot = defineSkill({
  name: "Shadow Drone",
  type: "SUMMON",
  color: "#fb923c",
  damage: 11,
  hp: 45,
  speed: 180,
  duration: 8,
  maxActive: 1,
});

export default defineFighter({
  name: "Crimson Hunter",
  color: "#fb7185",
  stats: { hp: 38, speed: 40, manaRegen: 22 },
  skills: [markKnife, crimsonDash, shockTrap, shadowBot],
  passive: {
    name: "Edge Surge",
    trigger: "ON_SKILL_CAST",
    cooldown: 6,
    action: { type: "BONUS_DAMAGE", amount: 12 },
  },
});
