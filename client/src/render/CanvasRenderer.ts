import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  FIGHTER_BODY_HEIGHT,
  GROUND_Y,
  PLATFORMS,
  STAGE_LEFT_X,
  STAGE_RIGHT_X,
  type RenderFighter,
  type RenderState,
  type UserSlot,
} from "@arena/shared";
import { drawAnimatedCharacter } from "./SpriteRenderer";

interface SnapshotEntry {
  state: RenderState;
  receivedAt: number;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class CanvasRenderer {
  private history: SnapshotEntry[] = [];
  private bgImage: HTMLImageElement | null = null;
  private dust: DustParticle[] = [];
  private lastDustAt = 0;

  constructor() {
    if (typeof Image !== "undefined") {
      const bg = new Image();
      bg.src = "/assets/stage-bg.jpg";
      this.bgImage = bg;
    }
  }

  public pushState(state: RenderState): void {
    this.history.push({ state, receivedAt: performance.now() });
    if (this.history.length > 3) {
      this.history.shift();
    }
  }

  public clear(): void {
    this.history = [];
    this.dust = [];
  }

  public render(
    ctx: CanvasRenderingContext2D,
    mySlot: UserSlot | "SPECTATOR",
    now: number,
  ): void {
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // 1. Scenic pixel-art sky, clouds, mountains, waterfalls & forest backdrop
    if (this.bgImage && this.bgImage.complete && this.bgImage.naturalWidth > 0) {
      ctx.drawImage(this.bgImage, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      sky.addColorStop(0, "#7dd3fc");
      sky.addColorStop(0.65, "#bae6fd");
      sky.addColorStop(1, "#fef3c7");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, ARENA_WIDTH, GROUND_Y);
    }

    // 2. Rivals-of-Aether chunky stone stage (towers + one-way platforms + carved stone floor)
    this.drawStage(ctx);

    if (this.history.length === 0) return;

    const latest = this.history[this.history.length - 1];
    const prev = this.history.length >= 2 ? this.history[this.history.length - 2] : latest;
    const span = Math.max(8, latest.receivedAt - prev.receivedAt);
    const renderTime = now - 14;
    const t =
      latest === prev ? 1 : Math.max(0, Math.min(1, (renderTime - prev.receivedAt) / span));

    const st = latest.state;
    const prevSt = prev.state;

    // Spawn running dust puffs for grounded moving fighters
    if (now - this.lastDustAt > 95) {
      this.lastDustAt = now;
      for (const slot of ["coder1", "coder2"] as const) {
        const f = st.fighters[slot];
        if (f.grounded && Math.abs(f.vx) > 40) {
          this.dust.push({
            x: f.x - f.facing * 12,
            y: f.y - 2,
            vx: -f.facing * (25 + Math.random() * 25),
            vy: -18 - Math.random() * 22,
            life: 0,
            maxLife: 0.32,
            size: 5 + Math.random() * 4,
          });
        }
      }
    }

    // Update & render dust particles
    this.dust = this.dust.filter((d) => {
      d.life += 1 / 60;
      d.x += d.vx * (1 / 60);
      d.y += d.vy * (1 / 60);
      if (d.life >= d.maxLife) return false;
      ctx.save();
      ctx.globalAlpha = (1 - d.life / d.maxLife) * 0.65;
      ctx.fillStyle = "#e7e5e4";
      ctx.fillRect(d.x - d.size / 2, d.y - d.size / 2, d.size, d.size);
      ctx.restore();
      return true;
    });

    // Sudden Death shrinking red zone
    if (st.suddenDeathActive) {
      const zr = lerp(prevSt.zoneRadius, st.zoneRadius, t);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.arc(ARENA_WIDTH / 2, GROUND_Y - 140, zr, 0, Math.PI * 2, true);
      ctx.fillStyle = "rgba(239, 68, 68, 0.2)";
      ctx.fill("evenodd");
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ARENA_WIDTH / 2, GROUND_Y - 140, zr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Traps on floor/platforms (with blooming Flower Trap visuals!)
    for (const trap of st.traps) {
      const isFlower = (trap.skillName ?? "").toLowerCase().includes("blossom") || trap.color.toLowerCase() === "#f472b6";
      const alpha =
        mySlot === "SPECTATOR" ? 0.72 : trap.ownerSlot === mySlot ? 0.96 : isFlower ? 0.45 : 0.28;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (isFlower) {
        // Blooming glowing lotus flower trap
        const pulse = 1 + Math.sin(now * 0.008) * 0.08;
        ctx.translate(trap.x, trap.y - 4);
        ctx.scale(pulse, pulse);
        // Subtle green leaves on stone floor
        ctx.fillStyle = "#16a34a";
        ctx.beginPath();
        ctx.ellipse(-12, 2, 12, 5, -0.25, 0, Math.PI * 2);
        ctx.ellipse(12, 2, 12, 5, 0.25, 0, Math.PI * 2);
        ctx.fill();
        // 5 glowing pink petals
        ctx.shadowColor = "#f472b6";
        ctx.shadowBlur = trap.armed ? 12 : 4;
        for (let i = 0; i < 5; i++) {
          const ang = (i * Math.PI * 2) / 5 - Math.PI / 2 + now * 0.001;
          ctx.fillStyle = i % 2 === 0 ? "#f472b6" : "#f9a8d4";
          ctx.beginPath();
          ctx.ellipse(Math.cos(ang) * 9, Math.sin(ang) * 6 - 3, 7, 10, ang + Math.PI / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        // Golden glowing pollen center
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(0, -3, 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = trap.color;
        ctx.lineWidth = 2.5;
        ctx.fillRect(trap.x - trap.radius * 0.65, trap.y - 6, trap.radius * 1.3, 8);
        ctx.strokeRect(trap.x - trap.radius * 0.65, trap.y - 6, trap.radius * 1.3, 8);
        if (trap.armed) {
          ctx.fillStyle = trap.color;
          ctx.fillRect(trap.x - 5, trap.y - 10, 10, 5);
        }
      }
      ctx.restore();
    }

    // AoE Zones
    for (const zone of st.zones) {
      ctx.save();
      if (!zone.armed) {
        ctx.strokeStyle = zone.color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `${zone.color}33`;
        ctx.beginPath();
        ctx.arc(zone.x, zone.y, zone.radius * zone.progress, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `${zone.color}55`;
        ctx.strokeStyle = zone.color;
        ctx.lineWidth = 3.5;
        ctx.globalAlpha = Math.max(0.28, zone.progress);
        ctx.beginPath();
        ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Summons (little floating elemental drone pixel sprites)
    for (const s of st.summons) {
      const prevSum = prevSt.summons.find((ps) => ps.id === s.id);
      const sx = prevSum ? lerp(prevSum.x, s.x, t) : s.x;
      const sy = prevSum ? lerp(prevSum.y, s.y, t) : s.y;
      const bob = Math.sin(now * 0.01) * 3;
      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(sx - 13, sy - 13 + bob, 26, 26);
      ctx.fillStyle = s.color;
      ctx.fillRect(sx - 11, sy - 11 + bob, 22, 22);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(sx - 6, sy - 4 + bob, 4, 4);
      ctx.fillRect(sx + 2, sy - 4 + bob, 4, 4);
      const bw = 28;
      const ratio = Math.max(0, Math.min(1, s.hp / s.maxHp));
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(sx - bw / 2, sy - 22 + bob, bw, 4);
      ctx.fillStyle = "#34d399";
      ctx.fillRect(sx - bw / 2, sy - 22 + bob, bw * ratio, 4);
      ctx.restore();
    }

    // Projectiles (with bespoke spinning Tornado vortex!)
    for (const proj of st.projectiles) {
      const prevP = prevSt.projectiles.find((pp) => pp.id === proj.id);
      const px = prevP ? lerp(prevP.x, proj.x, t) : proj.x;
      const py = prevP ? lerp(prevP.y, proj.y, t) : proj.y;
      const isTornado = (proj.skillName ?? "").toLowerCase().includes("tornado");

      if (isTornado) {
        ctx.save();
        ctx.translate(px, py);
        const spin = now * 0.015;
        // Layered swirling wind funnel rings
        for (let i = 0; i < 6; i++) {
          const yOff = 22 - i * 9;
          const rx = 8 + i * 3.8;
          const ry = 4 + i * 1.1;
          const wobble = Math.sin(spin + i * 1.2) * 3.5;
          ctx.strokeStyle = i % 2 === 0 ? "#a7f3d0" : "#34d399";
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.ellipse(wobble, yOff, rx, ry, 0, spin + i, spin + i + Math.PI * 1.55);
          ctx.stroke();
        }
        // Bright swirling core glow
        ctx.fillStyle = "rgba(167, 243, 208, 0.25)";
        ctx.beginPath();
        ctx.moveTo(-24, -26);
        ctx.lineTo(24, -26);
        ctx.lineTo(8, 24);
        ctx.lineTo(-8, 24);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        continue;
      }

      const speedLen = Math.hypot(proj.vx, proj.vy) || 1;
      const tx = px - (proj.vx / speedLen) * 22;
      const ty = py - (proj.vy / speedLen) * 22;

      ctx.save();
      ctx.strokeStyle = `${proj.color}99`;
      ctx.lineWidth = proj.radius * 1.15;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(px, py, proj.radius + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = proj.color;
      ctx.beginPath();
      ctx.arc(px, py, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(px - 2, py - 2, Math.max(2, proj.radius * 0.35), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Fighters (animated full-body sprites, respecting 3s stealth!)
    for (const slot of ["coder1", "coder2"] as const) {
      const f = st.fighters[slot];
      const pf = prevSt.fighters[slot];
      const fx = lerp(pf.x, f.x, t);
      const fy = lerp(pf.y, f.y, t);
      const isSelf = slot === mySlot;
      const isSpectator = mySlot === "SPECTATOR";
      if (f.stealth && !isSelf && !isSpectator) {
        // Completely hidden from enemy for 3 seconds!
        continue;
      }
      ctx.save();
      if (f.stealth) {
        ctx.globalAlpha = isSelf ? 0.38 : 0.22;
      }
      this.drawFighterHUDAndSprite(ctx, f, fx, fy, isSelf, now);
      ctx.restore();
    }

    // Subtle keyboard facing indicator (zero mouse crosshair/aim line)
    if (mySlot !== "SPECTATOR") {
      const selfF = st.fighters[mySlot];
      const pSelf = prevSt.fighters[mySlot];
      const sx = lerp(pSelf.x, selfF.x, t);
      const sy = lerp(pSelf.y, selfF.y, t) - FIGHTER_BODY_HEIGHT / 2;
      const tipX = sx + selfF.facing * 42;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
      ctx.beginPath();
      ctx.moveTo(tipX, sy);
      ctx.lineTo(tipX - selfF.facing * 9, sy - 6);
      ctx.lineTo(tipX - selfF.facing * 9, sy + 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Melee crescent slash arcs
    for (const sl of st.slashes ?? []) {
      ctx.save();
      ctx.translate(sl.x, sl.y);
      ctx.scale(sl.facing, 1);
      ctx.globalAlpha = sl.alpha;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 10 * sl.alpha;
      ctx.lineCap = "round";
      ctx.shadowColor = sl.color;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(-8, 0, sl.radius * (1.05 - sl.alpha * 0.15), -1.1, 1.05);
      ctx.stroke();

      ctx.strokeStyle = sl.color;
      ctx.lineWidth = 18 * sl.alpha;
      ctx.globalAlpha = sl.alpha * 0.55;
      ctx.beginPath();
      ctx.arc(-8, 0, sl.radius * (1.02 - sl.alpha * 0.15), -1.05, 0.95);
      ctx.stroke();
      ctx.restore();
    }

    // Floating damage numbers
    for (const ft of st.floatingTexts ?? []) {
      ctx.save();
      ctx.globalAlpha = ft.alpha;
      ctx.font = "900 18px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "#090d16";
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // VFX
    for (const v of st.vfx) {
      ctx.save();
      ctx.globalAlpha = v.alpha;
      if (v.kind === "ring") {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.radius * (1.2 - v.alpha * 0.45), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = `${v.color}77`;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.radius * (1.1 - v.alpha * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawStage(ctx: CanvasRenderingContext2D): void {
    // Brick pillars behind the two side towers (exact Rivals of Aether look!)
    for (const towerX of [215, 825]) {
      const tx = towerX + 12;
      const tw = 136;
      ctx.fillStyle = "#4b3832";
      ctx.fillRect(tx, 315, tw, GROUND_Y - 315);
      // Brick courses
      ctx.strokeStyle = "#2b1f1a";
      ctx.lineWidth = 2;
      for (let by = 325; by < GROUND_Y; by += 20) {
        ctx.fillStyle = (Math.floor(by / 20) % 2 === 0) ? "#634b42" : "#56413a";
        ctx.fillRect(tx, by, tw, 18);
        ctx.strokeRect(tx, by, tw, 18);
        const offset = (Math.floor(by / 20) % 2) * 20;
        for (let bx = tx + 22 + offset; bx < tx + tw; bx += 38) {
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx, by + 18);
          ctx.stroke();
        }
      }
      // Side rim outlines
      ctx.strokeStyle = "#1c1310";
      ctx.lineWidth = 3;
      ctx.strokeRect(tx, 315, tw, GROUND_Y - 315);
    }

    // One-way elevated stone platforms (lt1, lt2, rt1, rt2, mid)
    for (const pl of PLATFORMS) {
      const isPeak = pl.elevation === 3;
      ctx.save();
      // Drop shadow below ledge
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(pl.x + 2, pl.y + pl.h, pl.w, 6);
      // Carved stone cornice top
      ctx.fillStyle = "#1c1310";
      ctx.fillRect(pl.x - 2, pl.y - 2, pl.w + 4, pl.h + 4);
      ctx.fillStyle = isPeak ? "#8c7a6b" : "#8b7365";
      ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
      // Bright sunlit top edge
      ctx.fillStyle = isPeak ? "#fde68a" : "#c4b2a2";
      ctx.fillRect(pl.x, pl.y, pl.w, 5);
      // Decorative spiral rune band
      ctx.fillStyle = isPeak ? "#78350f" : "#5c463d";
      ctx.fillRect(pl.x + 4, pl.y + 9, pl.w - 8, 9);
      ctx.fillStyle = isPeak ? "#fbbf24" : "#a38d7e";
      for (let rx = pl.x + 14; rx < pl.x + pl.w - 14; rx += 22) {
        ctx.fillRect(rx, pl.y + 11, 10, 5);
      }
      if (isPeak) {
        ctx.font = "bold 10px Cascadia Code, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fef08a";
        ctx.fillText("CAO +15%", pl.x + pl.w / 2, pl.y - 6);
      }
      ctx.restore();
    }

    // Thick carved battle floor (y = GROUND_Y..ARENA_HEIGHT)
    ctx.fillStyle = "#1c1310";
    ctx.fillRect(0, GROUND_Y - 2, ARENA_WIDTH, ARENA_HEIGHT - GROUND_Y + 2);

    // Top stone curb slab
    ctx.fillStyle = "#947d6d";
    ctx.fillRect(0, GROUND_Y, ARENA_WIDTH, 20);
    ctx.fillStyle = "#cbb8a8"; // sunlit edge
    ctx.fillRect(0, GROUND_Y, ARENA_WIDTH, 5);

    // Carved lower stone wall blocks
    for (let y = GROUND_Y + 22; y < ARENA_HEIGHT; y += 34) {
      const row = Math.floor((y - GROUND_Y) / 34);
      const offset = (row % 2) * 38;
      for (let x = -offset; x < ARENA_WIDTH; x += 76) {
        ctx.fillStyle = row % 2 === 0 ? "#7a6458" : "#6c574d";
        ctx.fillRect(x + 2, y, 72, 30);
        ctx.fillStyle = "#8c7467";
        ctx.fillRect(x + 2, y, 72, 4);
      }
    }

    // Subtle green moss & hanging vines for organic Rivals-of-Aether charm
    ctx.fillStyle = "#4d7c0f";
    for (const mx of [110, 175, 455, 590, 725, 1020, 1090]) {
      ctx.fillRect(mx, GROUND_Y + 18, 22, 7);
      ctx.fillStyle = "#65a30d";
      ctx.fillRect(mx + 4, GROUND_Y + 18, 12, 4);
      ctx.fillStyle = "#4d7c0f";
    }
    ctx.fillStyle = "#3f6212";
    for (const vx of [150, 480, 710, 1055]) {
      ctx.fillRect(vx, GROUND_Y + 22, 5, 42);
      ctx.fillRect(vx + 5, GROUND_Y + 34, 4, 24);
    }

    // Subtle vertical stage boundary markers (left/right walls)
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(STAGE_LEFT_X - 4, GROUND_Y - 120, 4, 120);
    ctx.fillRect(STAGE_RIGHT_X, GROUND_Y - 120, 4, 120);
  }

  private drawFighterHUDAndSprite(
    ctx: CanvasRenderingContext2D,
    f: RenderFighter,
    fx: number,
    fy: number,
    isSelf: boolean,
    nowMs: number,
  ): void {
    // Shield bubble around full body
    if (f.shield > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(248, 250, 252, 0.9)";
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx, fy - FIGHTER_BODY_HEIGHT / 2, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Full-body articulated animated character sprite
    drawAnimatedCharacter(ctx, f, fx, fy, nowMs);

    // Floating pixel P1 / P2 triangular tag above head (exact Rivals of Aether style!)
    const tagY = fy - FIGHTER_BODY_HEIGHT - 22;
    const tagLabel = f.isDummy ? "BOT" : f.slot === "coder1" ? "P1" : "P2";
    const tagColor = f.isDummy ? "#94a3b8" : f.slot === "coder1" ? "#ef4444" : "#38bdf8";

    ctx.save();
    ctx.textAlign = "center";
    // Label pill
    ctx.font = "bold 12px Cascadia Code, monospace";
    ctx.fillStyle = "#0b0f1a";
    ctx.fillRect(fx - 15, tagY - 14, 30, 15);
    ctx.fillStyle = tagColor;
    ctx.fillText(tagLabel, fx, tagY - 2);
    // Triangle pointer
    ctx.fillStyle = tagColor;
    ctx.beginPath();
    ctx.moveTo(fx - 5, tagY + 2);
    ctx.lineTo(fx + 5, tagY + 2);
    ctx.lineTo(fx, tagY + 8);
    ctx.closePath();
    ctx.fill();

    // Cast progress bar
    if (f.castProgress > 0) {
      const bw = 54;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(fx - bw / 2, fy - FIGHTER_BODY_HEIGHT - 10, bw, 5);
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(fx - bw / 2, fy - FIGHTER_BODY_HEIGHT - 10, bw * f.castProgress, 5);
    }

    // Status labels beneath feet
    const tags: string[] = [];
    if (f.stealth) tags.push("TÀNG HÌNH");
    if (f.elevation >= 3) tags.push("CAO +15%");
    if (f.overloaded) tags.push("QUÁ TẢI CPU");
    else if (f.stunned) tags.push("STUN");
    if (f.slowed) tags.push("SLOW");
    if (f.empowered) tags.push("CƯỜNG HÓA");
    for (const m of f.marks) {
      tags.push(`${m.tag}:${m.stacks}`);
    }
    if (tags.length > 0) {
      ctx.font = "bold 10px Cascadia Code, monospace";
      ctx.fillStyle = "#fef08a";
      ctx.fillText(tags.join(" • "), fx, fy + 16);
    } else if (isSelf) {
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillText(f.name, fx, fy + 16);
    }
    ctx.restore();
  }
}
