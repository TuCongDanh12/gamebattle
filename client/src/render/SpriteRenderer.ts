import type { RenderFighter } from "@arena/shared";

type Archetype = "arcane" | "vanguard" | "crimson" | "frost" | "dummy" | "custom";

function detectArchetype(f: RenderFighter): Archetype {
  if (f.isDummy) return "dummy";
  const n = f.name.toLowerCase();
  if (n.includes("arcane") || n.includes("weaver")) return "arcane";
  if (n.includes("iron") || n.includes("vanguard")) return "vanguard";
  if (n.includes("crimson") || n.includes("hunter")) return "crimson";
  if (n.includes("frost") || n.includes("tactician")) return "frost";
  return "custom";
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/**
 * Crisp articulated pixel-art full-body sprite renderer (Rivals of Aether style).
 * Origin (fx, fy) is the character's feet touching the stone floor/platform.
 */
export function drawAnimatedCharacter(
  ctx: CanvasRenderingContext2D,
  f: RenderFighter,
  fx: number,
  fy: number,
  nowMs: number,
): void {
  const arch = detectArchetype(f);
  const t = nowMs * 0.001;
  const facing = f.facing || (f.slot === "coder1" ? 1 : -1);

  // Animation phase math
  const runCycle = Math.sin(t * 15);
  const runCycleCos = Math.cos(t * 15);
  const idleBob = Math.sin(t * 4.5) * 1.8;
  const capeWave = Math.sin(t * (f.animState === "run" ? 16 : 6)) * 4;

  let bobY = 0;
  let tilt = 0;
  let leftLegX = -7;
  let rightLegX = 3;
  let leftLegY = 0;
  let rightLegY = 0;
  let armRaise = 0;
  let scaleX = 1;
  let scaleY = 1;

  if (f.animState === "idle") {
    bobY = idleBob;
  } else if (f.animState === "run") {
    bobY = -Math.abs(runCycle) * 4;
    tilt = 0.14;
    leftLegX = -7 + runCycle * 8;
    rightLegX = 2 - runCycle * 8;
    leftLegY = runCycle > 0 ? -3 : 0;
    rightLegY = runCycle < 0 ? -3 : 0;
    armRaise = runCycleCos * 3;
  } else if (f.animState === "jump") {
    scaleX = 0.9;
    scaleY = 1.1;
    leftLegY = -5;
    rightLegY = -2;
    leftLegX = -6;
    rightLegX = 3;
    armRaise = -8;
  } else if (f.animState === "fall") {
    scaleX = 1.06;
    scaleY = 0.95;
    leftLegY = -3;
    rightLegY = -6;
    armRaise = -5;
  } else if (f.animState === "attack") {
    tilt = 0.22;
    bobY = -2;
    leftLegX = -9;
    rightLegX = 6;
    armRaise = -10;
    scaleX = 1.08;
    scaleY = 0.96;
  } else if (f.animState === "hurt") {
    tilt = -0.24;
    bobY = -3;
    armRaise = -6;
  }

  ctx.save();
  // Contact shadow on ground/platform directly beneath feet
  ctx.fillStyle = "rgba(8, 12, 22, 0.42)";
  ctx.beginPath();
  ctx.ellipse(fx, fy + 2, f.grounded ? 20 : 12, f.grounded ? 5 : 3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(fx, fy);
  ctx.scale(facing * scaleX, scaleY);
  ctx.rotate(tilt);

  if (f.hp <= 0) ctx.globalAlpha = 0.35;

  // Outline palette
  const outline = f.iframe ? "#ffffff" : f.animState === "hurt" || f.overloaded ? "#fca5a5" : "#0b0f1a";

  if (arch === "dummy") {
    // Classic wooden pixel training dummy that wobbles when hurt
    const wobble = f.animState === "hurt" ? Math.sin(t * 45) * 0.16 : 0;
    ctx.rotate(wobble);
    // Base stand
    px(ctx, -14, -6, 28, 6, "#5c3d28");
    px(ctx, -10, -10, 20, 4, "#7c5236");
    // Post
    px(ctx, -4, -38, 8, 30, "#6b462e");
    // Crossbar arms
    px(ctx, -20, -40, 40, 7, "#8f603f");
    px(ctx, -21, -41, 42, 1, "#1e1b18");
    // Hay torso
    px(ctx, -12, -46, 24, 24, "#1e1b18");
    px(ctx, -10, -44, 20, 20, "#d4a359");
    px(ctx, -8, -38, 16, 4, "#ef4444"); // painted target ring
    px(ctx, -4, -39, 8, 6, "#fef3c7");
    // Head sack
    px(ctx, -10, -62, 20, 18, "#1e1b18");
    px(ctx, -8, -60, 16, 14, "#e2b870");
    px(ctx, -4, -55, 3, 3, "#1e1b18"); // X eyes
    px(ctx, 2, -55, 3, 3, "#1e1b18");
    ctx.restore();
    return;
  }

  // Palette per fighter archetype
  const pal =
    arch === "arcane"
      ? { body: "#1d4ed8", accent: "#38bdf8", trim: "#e0f2fe", skin: "#fde68a", cape: "#0284c7", eye: "#67e8f9", boot: "#0f172a" }
      : arch === "vanguard"
        ? { body: "#334155", accent: "#60a5fa", trim: "#fbbf24", skin: "#cbd5e1", cape: "#1e40af", eye: "#7dd3fc", boot: "#1e293b" }
        : arch === "crimson"
          ? { body: "#7f1d1d", accent: "#fb7185", trim: "#fecdd3", skin: "#f1f5f9", cape: "#e11d48", eye: "#fda4af", boot: "#18181b" }
          : arch === "frost"
            ? { body: "#312e81", accent: "#a855f7", trim: "#bae6fd", skin: "#e0e7ff", cape: "#6366f1", eye: "#67e8f9", boot: "#0f172a" }
            : { body: "#1e293b", accent: f.color, trim: "#f8fafc", skin: "#fde68a", cape: f.color, eye: "#fef08a", boot: "#0f172a" };

  // 1. Flowing cape / scarf (animated multi-segment behind body)
  px(ctx, -18, -42 + bobY, 12, 16, outline);
  px(ctx, -16, -40 + bobY, 10, 12, pal.cape);
  px(ctx, -26 - Math.abs(capeWave) * 0.4, -36 + bobY + capeWave * 0.6, 12, 11, pal.cape);
  px(ctx, -32 - Math.abs(capeWave) * 0.6, -32 + bobY + capeWave * 1.1, 8, 7, pal.accent);

  // 2. Back leg & boot
  px(ctx, leftLegX - 2, -16 + leftLegY, 10, 16, outline);
  px(ctx, leftLegX, -14 + leftLegY, 6, 9, pal.body);
  px(ctx, leftLegX, -6 + leftLegY, 9, 6, pal.boot);

  // 3. Front leg & boot
  px(ctx, rightLegX - 2, -16 + rightLegY, 10, 16, outline);
  px(ctx, rightLegX, -14 + rightLegY, 6, 9, pal.accent);
  px(ctx, rightLegX, -6 + rightLegY, 9, 6, pal.boot);

  // 4. Chunky pixel torso
  const torsoW = arch === "vanguard" ? 28 : 22;
  const torsoX = -torsoW / 2;
  px(ctx, torsoX - 2, -40 + bobY, torsoW + 4, 28, outline);
  px(ctx, torsoX, -38 + bobY, torsoW, 24, pal.body);
  // Chest armor / robe trim
  px(ctx, torsoX + 2, -36 + bobY, torsoW - 4, 12, pal.accent);
  px(ctx, torsoX, -20 + bobY, torsoW, 4, pal.trim); // belt
  if (arch === "vanguard") {
    // Broad shoulder pauldrons
    px(ctx, -18, -42 + bobY, 12, 10, outline);
    px(ctx, -16, -40 + bobY, 8, 6, pal.trim);
    px(ctx, 6, -42 + bobY, 12, 10, outline);
    px(ctx, 8, -40 + bobY, 8, 6, pal.trim);
  }

  // 5. Head / Hood / Helmet
  const headY = -58 + bobY;
  px(ctx, -13, headY - 2, 26, 22, outline);
  if (arch === "vanguard") {
    // Knight helm + golden crest plume
    px(ctx, -11, headY, 22, 18, "#64748b");
    px(ctx, -8, headY + 3, 18, 6, "#0f172a"); // visor slit
    px(ctx, 0, headY + 4, 9, 4, pal.eye); // glowing eyes
    px(ctx, -4, headY - 9, 10, 9, pal.trim); // golden plume crest
    px(ctx, -10, headY - 6, 8, 5, pal.accent);
  } else if (arch === "crimson") {
    // Sharp hooded assassin + glowing mask
    px(ctx, -11, headY, 22, 18, pal.body);
    px(ctx, -14, headY + 2, 6, 8, pal.body); // hood point
    px(ctx, -6, headY + 5, 16, 12, "#18181b"); // mask
    px(ctx, 2, headY + 7, 7, 4, pal.eye); // sharp eyes
    px(ctx, -8, headY - 4, 18, 5, pal.accent); // hood rim
  } else if (arch === "frost") {
    // Crystalline frost crown + visor
    px(ctx, -11, headY, 22, 18, pal.body);
    px(ctx, -6, headY + 5, 16, 11, pal.skin);
    px(ctx, 1, headY + 7, 8, 4, pal.eye);
    // Ice crown spikes
    px(ctx, -10, headY - 9, 5, 9, "#67e8f9");
    px(ctx, -2, headY - 12, 6, 12, "#c084fc");
    px(ctx, 6, headY - 8, 5, 8, "#67e8f9");
  } else {
    // Hooded arcane mage (or custom hero)
    px(ctx, -11, headY, 22, 18, pal.body);
    px(ctx, -15, headY + 2, 6, 7, pal.cape);
    px(ctx, -6, headY + 4, 15, 12, "#0f172a"); // deep shadow face
    px(ctx, 1, headY + 8, 4, 4, pal.eye); // twin glowing eyes
    px(ctx, 7, headY + 8, 3, 4, pal.eye);
    px(ctx, -9, headY - 5, 18, 5, pal.accent);
  }

  // 6. Front arm & signature weapon (swings up/forward on attack!)
  const handX = 11;
  const handY = -30 + bobY + armRaise;
  px(ctx, handX - 3, handY - 3, 10, 10, outline);
  px(ctx, handX - 1, handY - 1, 6, 6, pal.trim);

  if (arch === "arcane") {
    // Glowing arcane staff + floating cyan orb
    const attackExt = f.animState === "attack" ? 10 : 0;
    px(ctx, handX + 3, handY - 22, 4, 38, "#78350f");
    px(ctx, handX + 1 + attackExt * 0.4, handY - 28, 10, 10, "#38bdf8");
    px(ctx, handX + 3 + attackExt * 0.4, handY - 26, 6, 6, "#e0f2fe");
  } else if (arch === "vanguard") {
    // Tower shield + sapphire lance
    const thrust = f.animState === "attack" ? 14 : 0;
    px(ctx, handX + 2 + thrust, handY - 2, 26, 5, "#60a5fa");
    px(ctx, handX + 22 + thrust, handY - 5, 8, 11, "#e0f2fe");
    px(ctx, -19, -36 + bobY, 12, 22, outline);
    px(ctx, -17, -34 + bobY, 8, 18, "#2563eb");
    px(ctx, -15, -31 + bobY, 4, 12, "#fbbf24");
  } else if (arch === "crimson") {
    // Twin curved crimson energy daggers
    const slash = f.animState === "attack" ? 12 : 0;
    px(ctx, handX + 3 + slash, handY - 4, 18, 4, "#fb7185");
    px(ctx, handX + 15 + slash, handY - 6, 6, 4, "#ffe4e6");
    px(ctx, -16, -24 + bobY, 14, 4, "#fb7185");
  } else if (arch === "frost") {
    // Crystal frost wand + orbiting ice diamond
    const orbitX = handX + 8 + Math.cos(t * 5) * 6;
    const orbitY = handY - 22 + Math.sin(t * 5) * 4;
    px(ctx, handX + 2, handY - 18, 4, 30, "#c084fc");
    px(ctx, orbitX - 4, orbitY - 4, 8, 8, "#67e8f9");
    px(ctx, orbitX - 2, orbitY - 2, 4, 4, "#ffffff");
  } else {
    // Custom hero energy blade
    const slash = f.animState === "attack" ? 12 : 0;
    px(ctx, handX + 2 + slash, handY - 4, 20, 5, pal.accent);
    px(ctx, handX + 18 + slash, handY - 6, 5, 5, "#ffffff");
  }

  // White hit-flash overlay on damage
  if (f.animState === "hurt") {
    ctx.globalAlpha = 0.25;
    px(ctx, -16, -60 + bobY, 34, 60, "#ffffff");
  }

  ctx.restore();
}
