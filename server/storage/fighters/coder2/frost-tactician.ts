import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu mặc định #2 Coder 2 (Xạ thủ kiểm soát băng) — tự do chỉnh sửa hoặc nhân bản!
const frostNeedle = defineSkill({
  name: "Frost Needle",
  type: "PROJECTILE",
  color: "#a855f7",
  damage: 20,
  speed: 640,
  radius: 9,
  maxDuration: 1.6,
  homing: true,
  wallPass: true,
  effects: [{ type: "SLOW", ratio: 0.3, duration: 1.5 }],
});

const blizzardRing = defineSkill({
  name: "Blizzard Ring",
  type: "AOE_ZONE",
  color: "#818cf8",
  damage: 46,
  radius: 95,
  delay: 0.35,
  duration: 1.0,
  effects: [{ type: "STUN", duration: 0.55 }],
});

const iceTrap = defineSkill({
  name: "Ice Trap",
  type: "TRAP",
  color: "#22d3ee",
  damage: 32,
  radius: 48,
  maxActive: 2,
  duration: 14,
  effects: [{ type: "SLOW", ratio: 0.4, duration: 2.0 }],
});

const cryoBarrier = defineSkill({
  name: "Cryo Barrier",
  type: "SHIELD",
  color: "#cbd5e1",
  absorb: 72,
  duration: 3.0,
});

export default defineFighter({
  name: "Frost Tactician",
  color: "#a855f7",
  stats: { hp: 36, speed: 30, manaRegen: 34 },
  skills: [frostNeedle, blizzardRing, iceTrap, cryoBarrier],
  passive: {
    name: "Ice Ward",
    trigger: "ON_DAMAGED",
    cooldown: 9,
    action: { type: "SHIELD", amount: 30, duration: 2.5 },
  },
});
