import type { RenderFighter } from "@arena/shared";
import { getFighterAvatarUrl } from "./avatarMap";

type Archetype =
  | "arcane"
  | "vanguard"
  | "ronin"
  | "crimson"
  | "frost"
  | "monk"
  | "sylph"
  | "dummy"
  | "custom";

function detectArchetype(f: RenderFighter): Archetype {
  if (f.isDummy) return "dummy";
  const n = f.name.toLowerCase();
  if (n.includes("sylph")) return "sylph";
  if (n.includes("arcane") || n.includes("weaver")) return "arcane";
  if (n.includes("iron") || n.includes("vanguard")) return "vanguard";
  if (n.includes("blade") || n.includes("ronin")) return "ronin";
  if (n.includes("crimson") || n.includes("hunter")) return "crimson";
  if (n.includes("frost") || n.includes("tactician")) return "frost";
  if (n.includes("thunder") || n.includes("monk")) return "monk";
  return "custom";
}

const headImgCache = new Map<string, HTMLImageElement>();

function getHeadPortrait(name: string): HTMLImageElement | null {
  const url = getFighterAvatarUrl(name);
  if (!url || typeof Image === "undefined") return null;
  let img = headImgCache.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    headImgCache.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function drawCapsuleLimb(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
  outline = "#090d16",
): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = outline;
  ctx.lineWidth = width + 3.5;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * Smooth cel-shaded / painterly full-body articulated character renderer (NO blocky pixels!).
 * Origin (fx, fy) is the character's feet touching the stone floor or platform.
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

  const runSin = Math.sin(t * 14);
  const runCos = Math.cos(t * 14);
  const idleBob = Math.sin(t * 4.2) * 2.2;
  const capeSway = Math.sin(t * (f.animState === "run" ? 15 : 4.5)) * 7;

  let bodyY = 0;
  let tilt = 0;
  let lKneeX = -6;
  let lKneeY = -14;
  let lFootX = -9;
  let lFootY = -2;
  let rKneeX = 6;
  let rKneeY = -14;
  let rFootX = 8;
  let rFootY = -2;
  let armSwing = 0;
  let weaponAngle = -0.25;
  let scaleX = 1;
  let scaleY = 1;

  if (f.animState === "idle") {
    bodyY = idleBob;
    weaponAngle = -0.3 + Math.sin(t * 3.5) * 0.08;
  } else if (f.animState === "run") {
    bodyY = -Math.abs(runSin) * 5;
    tilt = 0.22;
    lKneeX = runSin * 11;
    lFootX = runSin * 15 - (runCos > 0 ? 4 : 0);
    lFootY = runSin > 0 ? -7 : -2;
    rKneeX = -runSin * 11;
    rFootX = -runSin * 15 + (runCos < 0 ? 4 : 0);
    rFootY = runSin < 0 ? -7 : -2;
    armSwing = -runSin * 11;
    weaponAngle = -0.55 + runCos * 0.16;
  } else if (f.animState === "jump") {
    scaleX = 0.94;
    scaleY = 1.08;
    lKneeX = 7;
    lKneeY = -18;
    lFootX = -3;
    lFootY = -8;
    rKneeX = -4;
    rKneeY = -15;
    rFootX = -10;
    rFootY = -4;
    armSwing = -10;
    weaponAngle = -0.9;
  } else if (f.animState === "fall") {
    scaleX = 1.05;
    scaleY = 0.95;
    lKneeX = -6;
    lFootX = -12;
    lFootY = -5;
    rKneeX = 8;
    rFootX = 13;
    rFootY = -9;
    armSwing = -8;
    weaponAngle = -1.1;
  } else if (f.animState === "attack") {
    tilt = 0.28;
    bodyY = -2;
    lFootX = -16;
    rFootX = 15;
    lKneeX = -9;
    rKneeX = 11;
    armSwing = 16;
    weaponAngle = 0.42;
    scaleX = 1.06;
    scaleY = 0.96;
  } else if (f.animState === "hurt") {
    tilt = -0.26;
    bodyY = -3;
    armSwing = -9;
    weaponAngle = -1.2;
  }

  ctx.save();
  // Soft realistic contact shadow on ground/platform
  const shadowGrad = ctx.createRadialGradient(fx, fy + 2, 2, fx, fy + 2, f.grounded ? 26 : 16);
  shadowGrad.addColorStop(0, "rgba(0,0,0,0.48)");
  shadowGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(fx, fy + 2, f.grounded ? 26 : 16, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(fx, fy);
  ctx.scale(facing * scaleX, scaleY);
  ctx.rotate(tilt);

  if (f.hp <= 0) ctx.globalAlpha = 0.3;

  // Training Dummy — smooth crafted wooden sparring dummy
  if (arch === "dummy") {
    const wobble = f.animState === "hurt" ? Math.sin(t * 48) * 0.14 : 0;
    ctx.rotate(wobble);
    // Base pedestal
    ctx.fillStyle = "#5c3d28";
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-18, -8, 36, 8, 4);
    ctx.fill();
    ctx.stroke();
    // Wooden post
    ctx.fillStyle = "#784f32";
    ctx.fillRect(-5, -56, 10, 50);
    // Crossbar arms
    ctx.fillStyle = "#8f613f";
    ctx.beginPath();
    ctx.roundRect(-24, -44, 48, 8, 4);
    ctx.fill();
    ctx.stroke();
    // Burlap torso
    const torsoGrad = ctx.createLinearGradient(-13, -52, 13, -20);
    torsoGrad.addColorStop(0, "#e2b870");
    torsoGrad.addColorStop(1, "#a67536");
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.roundRect(-13, -49, 26, 28, 8);
    ctx.fill();
    ctx.stroke();
    // Target bullseye
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -35, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.arc(0, -35, 3, 0, Math.PI * 2);
    ctx.fill();
    // Smooth round burlap head
    ctx.fillStyle = torsoGrad;
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -60, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // X eyes
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-6, -63);
    ctx.lineTo(-2, -59);
    ctx.moveTo(-2, -63);
    ctx.lineTo(-6, -59);
    ctx.moveTo(2, -63);
    ctx.lineTo(6, -59);
    ctx.moveTo(6, -63);
    ctx.lineTo(2, -59);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pal =
    arch === "arcane"
      ? { body: "#1e3a8a", mid: "#0284c7", glow: "#38bdf8", trim: "#e0f2fe", leg: "#0f172a", boot: "#1e293b", cape: "#0369a1" }
      : arch === "vanguard"
        ? { body: "#334155", mid: "#2563eb", glow: "#60a5fa", trim: "#fbbf24", leg: "#1e293b", boot: "#0f172a", cape: "#1e3a8a" }
        : arch === "ronin"
          ? { body: "#0f172a", mid: "#0e7490", glow: "#22d3ee", trim: "#e0f2fe", leg: "#1e293b", boot: "#090d16", cape: "#155e75" }
          : arch === "crimson"
            ? { body: "#450a0a", mid: "#be123c", glow: "#fb7185", trim: "#fecdd3", leg: "#18181b", boot: "#09090b", cape: "#e11d48" }
            : arch === "frost"
              ? { body: "#1e1b4b", mid: "#6d28d9", glow: "#a855f7", trim: "#bae6fd", leg: "#1e1b4b", boot: "#0f172a", cape: "#4f46e5" }
              : arch === "monk"
                ? { body: "#451a03", mid: "#b45309", glow: "#fbbf24", trim: "#fef3c7", leg: "#292524", boot: "#1c1917", cape: "#991b1b" }
                : arch === "sylph"
                  ? { body: "#064e3b", mid: "#10b981", glow: "#6ee7b7", trim: "#fbcfe8", leg: "#065f46", boot: "#022c22", cape: "#34d399" }
                  : { body: "#1e293b", mid: f.color, glow: f.color, trim: "#f8fafc", leg: "#0f172a", boot: "#090d16", cape: f.color };

  // 1. Flowing curved bezier cloak / scarf behind body
  ctx.save();
  const capeGrad = ctx.createLinearGradient(-4, -46 + bodyY, -34, -10 + bodyY);
  capeGrad.addColorStop(0, pal.mid);
  capeGrad.addColorStop(1, pal.cape);
  ctx.fillStyle = capeGrad;
  ctx.strokeStyle = "#090d16";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-4, -46 + bodyY);
  ctx.quadraticCurveTo(-24, -40 + bodyY + capeSway * 0.4, -36 - Math.abs(capeSway) * 0.6, -16 + bodyY + capeSway);
  ctx.quadraticCurveTo(-22, -12 + bodyY + capeSway * 0.5, -6, -24 + bodyY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 2. Back articulated leg (hip -> knee -> boot)
  drawCapsuleLimb(ctx, -3, -24 + bodyY, lKneeX, lKneeY + bodyY * 0.3, 8, pal.leg);
  drawCapsuleLimb(ctx, lKneeX, lKneeY + bodyY * 0.3, lFootX, lFootY, 7, pal.boot);

  // 3. Back arm
  drawCapsuleLimb(ctx, -6, -42 + bodyY, -11 - armSwing * 0.4, -27 + bodyY, 7, pal.body);

  // 4. Front articulated leg
  drawCapsuleLimb(ctx, 3, -24 + bodyY, rKneeX, rKneeY + bodyY * 0.3, 8.5, pal.mid);
  drawCapsuleLimb(ctx, rKneeX, rKneeY + bodyY * 0.3, rFootX, rFootY, 7.5, pal.boot);

  // 5. Shaded athletic torso / armor cuirass / robe
  const torsoGrad = ctx.createLinearGradient(-12, -48 + bodyY, 12, -20 + bodyY);
  torsoGrad.addColorStop(0, pal.mid);
  torsoGrad.addColorStop(1, pal.body);
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = f.iframe ? "#ffffff" : "#090d16";
  ctx.lineWidth = f.iframe ? 3 : 2.2;
  ctx.beginPath();
  const tw = arch === "vanguard" ? 14 : arch === "monk" ? 13 : 11;
  ctx.moveTo(-tw, -46 + bodyY);
  ctx.lineTo(tw, -46 + bodyY);
  ctx.quadraticCurveTo(tw - 1, -26 + bodyY, tw - 3, -22 + bodyY);
  ctx.lineTo(-tw + 3, -22 + bodyY);
  ctx.quadraticCurveTo(-tw + 1, -26 + bodyY, -tw, -46 + bodyY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Chest trim / sash / golden belt
  ctx.fillStyle = pal.trim;
  ctx.fillRect(-tw + 2, -26 + bodyY, (tw - 2) * 2, 4);
  if (arch === "vanguard" || arch === "ronin") {
    // Sleek metallic shoulder pauldron
    const shGrad = ctx.createLinearGradient(-10, -49 + bodyY, 14, -37 + bodyY);
    shGrad.addColorStop(0, pal.trim);
    shGrad.addColorStop(1, pal.mid);
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(-9, -45 + bodyY, 9, 6, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 6. High-detail painted hero portrait smoothly integrated as head/bust!
  const headR = arch === "vanguard" ? 15 : 14;
  const headY = -58 + bodyY;
  const headImg = getHeadPortrait(f.name);
  ctx.save();
  ctx.beginPath();
  ctx.arc(1, headY, headR, 0, Math.PI * 2);
  ctx.closePath();
  if (headImg) {
    ctx.save();
    ctx.clip();
    // Draw portrait facing naturally
    ctx.drawImage(headImg, 1 - headR, headY - headR, headR * 2, headR * 2);
    ctx.restore();
  } else if (arch === "sylph") {
    // Elegant emerald wind-blossom staff with floating petals
    ctx.fillStyle = "#065f46";
    ctx.fillRect(-2, -32, 4, 44);
    ctx.fillStyle = "#f472b6";
    ctx.shadowColor = "#34d399";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, -35, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#a7f3d0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -35, 11, t * 4, t * 4 + Math.PI * 1.3);
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    ctx.fillStyle = pal.mid;
    ctx.fill();
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(6, headY - 1, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Glowing rim ring matching archetype
  ctx.strokeStyle = f.iframe ? "#ffffff" : f.animState === "hurt" ? "#fca5a5" : pal.glow;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(1, headY, headR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 7. Front arm & signature gleaming weapon
  const handX = 11 + armSwing * 0.55;
  const handY = -32 + bodyY + (f.animState === "attack" ? -3 : 0);
  drawCapsuleLimb(ctx, 5, -42 + bodyY, handX, handY, 7, pal.mid);

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(weaponAngle);

  if (arch === "ronin") {
    // Sleek glowing cyan katana!
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-10, -2, 12, 4);
    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(1, -5, 3, 10);
    const bladeGrad = ctx.createLinearGradient(4, 0, 44, 0);
    bladeGrad.addColorStop(0, "#e0f2fe");
    bladeGrad.addColorStop(1, "#06b6d4");
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(4, -2.5);
    ctx.quadraticCurveTo(28, -4.5, 46, -1);
    ctx.lineTo(40, 2.5);
    ctx.lineTo(4, 2.5);
    ctx.closePath();
    ctx.fill();
  } else if (arch === "monk") {
    // Crackling golden lightning gauntlet!
    ctx.fillStyle = "#fbbf24";
    ctx.strokeStyle = "#fef3c7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(4, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Lightning aura arcs
    ctx.strokeStyle = "#fef08a";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-2, -6 + Math.sin(t * 25) * 3);
    ctx.lineTo(8, -11);
    ctx.lineTo(14, -4 + Math.cos(t * 25) * 3);
    ctx.stroke();
  } else if (arch === "vanguard") {
    // Heavy sapphire lance + curved shield aura
    ctx.fillStyle = "#334155";
    ctx.fillRect(-14, -2.5, 40, 5);
    const tipGrad = ctx.createLinearGradient(24, -6, 46, 0);
    tipGrad.addColorStop(0, "#93c5fd");
    tipGrad.addColorStop(1, "#ffffff");
    ctx.fillStyle = tipGrad;
    ctx.beginPath();
    ctx.moveTo(22, -7);
    ctx.lineTo(46, 0);
    ctx.lineTo(22, 7);
    ctx.closePath();
    ctx.fill();
  } else if (arch === "arcane") {
    // Tall carved arcane staff + orbiting glowing energy sphere
    ctx.fillStyle = "#451a03";
    ctx.fillRect(-3, -34, 5, 48);
    ctx.fillStyle = "#38bdf8";
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, -37, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e0f2fe";
    ctx.beginPath();
    ctx.arc(-1, -38, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  } else if (arch === "crimson") {
    // Curved glowing crimson energy dagger
    ctx.fillStyle = "#fb7185";
    ctx.shadowColor = "#e11d48";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.quadraticCurveTo(18, -8, 28, -2);
    ctx.lineTo(20, 4);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  } else if (arch === "frost") {
    // Crystalline frost wand + orbiting ice prism
    ctx.fillStyle = "#c084fc";
    ctx.fillRect(-2, -26, 4, 38);
    ctx.fillStyle = "#67e8f9";
    ctx.shadowColor = "#a855f7";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.lineTo(7, -28);
    ctx.lineTo(0, -20);
    ctx.lineTo(-7, -28);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  } else if (arch === "sylph") {
    // Elegant emerald wind-blossom staff with floating petals
    ctx.fillStyle = "#065f46";
    ctx.fillRect(-2, -32, 4, 44);
    ctx.fillStyle = "#f472b6";
    ctx.shadowColor = "#34d399";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, -35, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#a7f3d0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -35, 11, t * 4, t * 4 + Math.PI * 1.3);
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    // Custom hero energy blade
    ctx.fillStyle = pal.glow;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(30, -1);
    ctx.lineTo(26, 4);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Subtle damage hit-flash
  if (f.animState === "hurt") {
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(0, -36 + bodyY, 22, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
