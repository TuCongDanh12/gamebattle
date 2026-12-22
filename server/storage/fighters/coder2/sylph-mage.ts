import { defineSkill, defineFighter } from "@arena/sdk";

// Pháp sư gió & ảo ảnh Sylph Mage — lốc xoáy choáng, hồi máu, bẫy hoa choáng, tàng hình 3s
const tempestTornado = defineSkill({
  name: "Tempest Tornado",
  type: "PROJECTILE",
  color: "#34d399",
  damage: 24,
  speed: 520,
  radius: 18,
  maxDuration: 2.0,
  homing: true,
  effects: [
    { type: "STUN", duration: 0.75 },
    { type: "KNOCKBACK", force: 160 },
  ],
});

const verdantHeal = defineSkill({
  name: "Verdant Heal",
  type: "SHIELD",
  color: "#4ade80",
  absorb: 20,
  heal: 55,
  duration: 2.0,
});

const blossomTrap = defineSkill({
  name: "Blossom Trap",
  type: "TRAP",
  color: "#f472b6",
  damage: 28,
  radius: 52,
  maxActive: 2,
  duration: 15,
  effects: [{ type: "STUN", duration: 0.85 }],
});

const veilOfMist = defineSkill({
  name: "Veil of Mist",
  type: "SHIELD",
  color: "#a7f3d0",
  absorb: 25,
  duration: 3.0,
  stealthDuration: 3.0,
});

export default defineFighter({
  name: "Sylph Mage",
  color: "#34d399",
  stats: { hp: 36, speed: 30, manaRegen: 34 },
  skills: [tempestTornado, verdantHeal, blossomTrap, veilOfMist],
  passive: {
    name: "Nature Grace",
    trigger: "PERIODIC",
    cooldown: 8,
    action: { type: "MANA_RESTORE", amount: 15 },
  },
});
