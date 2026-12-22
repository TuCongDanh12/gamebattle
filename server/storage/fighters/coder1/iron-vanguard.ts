import { defineSkill, defineFighter } from "@arena/sdk";

// Mẫu mặc định #2 Coder 1 (Đấu sĩ chống chịu) — tự do chỉnh sửa hoặc nhân bản!
const shieldLance = defineSkill({
  name: "Shield Lance",
  type: "PROJECTILE",
  color: "#60a5fa",
  damage: 28,
  speed: 580,
  radius: 13,
  maxDuration: 1.4,
  piercing: true,
  effects: [{ type: "KNOCKBACK", force: 210 }],
});

const quakeField = defineSkill({
  name: "Quake Field",
  type: "AOE_ZONE",
  color: "#f59e0b",
  damage: 44,
  radius: 105,
  delay: 0.35,
  duration: 1.2,
  effects: [{ type: "SLOW", ratio: 0.35, duration: 1.4 }],
});

const vanguardCharge = defineSkill({
  name: "Vanguard Charge",
  type: "DASH",
  color: "#34d399",
  distance: 175,
  iFrameDuration: 0.16,
  damage: 26,
  effects: [{ type: "STUN", duration: 0.5 }],
});

const titanWall = defineSkill({
  name: "Titan Wall",
  type: "SHIELD",
  color: "#e2e8f0",
  absorb: 95,
  duration: 3.5,
});

export default defineFighter({
  name: "Iron Vanguard",
  color: "#60a5fa",
  stats: { hp: 58, speed: 24, manaRegen: 18 },
  skills: [shieldLance, quakeField, vanguardCharge, titanWall],
  passive: {
    name: "Second Wind",
    trigger: "ON_LOW_HP",
    cooldown: 12,
    action: { type: "HEAL", amount: 30 },
  },
});
