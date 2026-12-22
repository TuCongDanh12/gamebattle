import {
  ARENA_CENTER,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PILLARS,
  PLATFORMS,
  type RenderFighter,
  type RenderState,
  type UserSlot,
} from "@arena/shared";
import { ARENA_BG_URL, getFighterAvatarUrl, getFighterInitials } from "./avatarMap";

interface SnapshotEntry {
  state: RenderState;
  receivedAt: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const ELEV_SCALE = 0.65;

export class CanvasRenderer {
  private history: SnapshotEntry[] = [];
  private cursorX = ARENA_WIDTH / 2;
  private cursorY = ARENA_HEIGHT / 2;
  private bgImage: HTMLImageElement | null = null;
  private avatarCache = new Map<string, HTMLImageElement>();

  constructor() {
    if (typeof Image !== "undefined") {
      const bg = new Image();
      bg.src = ARENA_BG_URL;
      this.bgImage = bg;
    }
  }

  private getAvatarImage(name: string): HTMLImageElement | null {
    const url = getFighterAvatarUrl(name);
    if (!url || typeof Image === "undefined") return null;
    let img = this.avatarCache.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      this.avatarCache.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  public pushState(state: RenderState): void {
    this.history.push({ state, receivedAt: performance.now() });
    if (this.history.length > 3) {
      this.history.shift();
    }
  }

  public setCursor(x: number, y: number): void {
    this.cursorX = x;
    this.cursorY = y;
  }

  public clear(): void {
    this.history = [];
  }

  public render(
    ctx: CanvasRenderingContext2D,
    mySlot: UserSlot | "SPECTATOR",
    now: number,
  ): void {
    ctx.clearRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Rich arena environment background image (fallback to tactical grid while loading)
    if (this.bgImage && this.bgImage.complete && this.bgImage.naturalWidth > 0) {
      ctx.drawImage(this.bgImage, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      // Light dark scrim so projectiles, platforms, and fighters stay razor readable
      ctx.fillStyle = "rgba(6, 12, 26, 0.34)";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else {
      ctx.fillStyle = "#0b1222";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= ARENA_WIDTH; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, ARENA_HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y <= ARENA_HEIGHT; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(ARENA_WIDTH, y);
        ctx.stroke();
      }
    }

    // Draw 3-tier elevated stone platforms ("nấc đá") with cliff depth!
    this.drawPlatforms(ctx);

    if (this.history.length === 0) return;

    const latest = this.history[this.history.length - 1];
    const prev = this.history.length >= 2 ? this.history[this.history.length - 2] : latest;
    const span = Math.max(16, latest.receivedAt - prev.receivedAt);
    const renderTime = now - 33;
    const t =
      latest === prev ? 1 : Math.max(0, Math.min(1, (renderTime - prev.receivedAt) / span));

    const st = latest.state;
    const prevSt = prev.state;

    // Sudden Death shrinking red ring
    if (st.suddenDeathActive) {
      const zr = lerp(prevSt.zoneRadius, st.zoneRadius, t);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.arc(ARENA_CENTER.x, ARENA_CENTER.y, zr, 0, Math.PI * 2, true);
      ctx.fillStyle = "rgba(239, 68, 68, 0.22)";
      ctx.fill("evenodd");
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ARENA_CENTER.x, ARENA_CENTER.y, zr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Traps (owner crisp, enemy dim 0.22, spectator 0.55)
    for (const trap of st.traps) {
      const alpha =
        mySlot === "SPECTATOR" ? 0.55 : trap.ownerSlot === mySlot ? 0.95 : 0.22;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = trap.color;
      ctx.fillStyle = `${trap.color}22`;
      ctx.lineWidth = trap.armed ? 2.5 : 1.5;
      if (!trap.armed) ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(trap.x, trap.y, trap.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(trap.x, trap.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = trap.color;
      ctx.fill();
      ctx.restore();
    }

    // AoE Zones
    for (const zone of st.zones) {
      ctx.save();
      if (!zone.armed) {
        ctx.strokeStyle = zone.color;
        ctx.lineWidth = 2;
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
        ctx.fillStyle = `${zone.color}44`;
        ctx.strokeStyle = zone.color;
        ctx.lineWidth = 3;
        ctx.globalAlpha = Math.max(0.25, zone.progress);
        ctx.beginPath();
        ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Pillars (4 symmetric stone obstacles with 3D rim + shadow)
    for (const p of PILLARS) {
      ctx.save();
      // Drop shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.ellipse(p.x + 4, p.y + 8, p.radius + 2, p.radius, 0, 0, Math.PI * 2);
      ctx.fill();
      // Outer carved ring
      const grad = ctx.createRadialGradient(p.x - 12, p.y - 12, 6, p.x, p.y, p.radius);
      grad.addColorStop(0, "#475569");
      grad.addColorStop(0.65, "#273449");
      grad.addColorStop(1, "#0f172a");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Inner arcane sigil ring
      ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Summons
    for (const s of st.summons) {
      const prevSum = prevSt.summons.find((ps) => ps.id === s.id);
      const sx = prevSum ? lerp(prevSum.x, s.x, t) : s.x;
      const sy = prevSum ? lerp(prevSum.y, s.y, t) : s.y;
      ctx.save();
      ctx.fillStyle = s.color;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 - Math.PI / 2;
        const px = sx + Math.cos(ang) * s.radius;
        const py = sy + Math.sin(ang) * s.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const bw = 28;
      const ratio = Math.max(0, Math.min(1, s.hp / s.maxHp));
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(sx - bw / 2, sy - s.radius - 10, bw, 4);
      ctx.fillStyle = "#34d399";
      ctx.fillRect(sx - bw / 2, sy - s.radius - 10, bw * ratio, 4);
      ctx.restore();
    }

    // Projectiles (lifted by z height with ground shadow)
    for (const proj of st.projectiles) {
      const prevP = prevSt.projectiles.find((pp) => pp.id === proj.id);
      const px = prevP ? lerp(prevP.x, proj.x, t) : proj.x;
      const py = prevP ? lerp(prevP.y, proj.y, t) : proj.y;
      const pz = prevP ? lerp(prevP.z ?? 0, proj.z ?? 0, t) : proj.z ?? 0;
      const liftY = py - pz * ELEV_SCALE;

      const speedLen = Math.hypot(proj.vx, proj.vy) || 1;
      const tx = px - (proj.vx / speedLen) * 20;
      const ty = liftY - (proj.vy / speedLen) * 20;

      ctx.save();
      // Ground shadow
      if (pz > 2) {
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(px, py, proj.radius * 0.85, proj.radius * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = `${proj.color}66`;
      ctx.lineWidth = proj.radius * 1.1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, liftY);
      ctx.stroke();

      ctx.fillStyle = proj.color;
      ctx.beginPath();
      ctx.arc(px, liftY, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      if (proj.wallPass || proj.piercing) {
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Fighters (sorted by ground Y + elevation so higher fighters overlap properly)
    const order: UserSlot[] = ["coder1", "coder2"];
    order.sort((a, b) => {
      const fa = st.fighters[a];
      const fb = st.fighters[b];
      return fa.elevation - fb.elevation || fa.y - fb.y;
    });

    for (const slot of order) {
      const f = st.fighters[slot];
      const pf = prevSt.fighters[slot];
      const fx = lerp(pf.x, f.x, t);
      const fy = lerp(pf.y, f.y, t);
      const fz = lerp(pf.z ?? 0, f.z ?? 0, t);
      const angle = lerpAngle(pf.aimAngle, f.aimAngle, t);
      this.drawFighter(ctx, f, fx, fy, fz, angle, slot === mySlot);
    }

    // Aim crosshair for active player
    if (mySlot !== "SPECTATOR") {
      ctx.save();
      ctx.strokeStyle = "rgba(248, 250, 252, 0.78)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.cursorX, this.cursorY, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(this.cursorX - 15, this.cursorY);
      ctx.lineTo(this.cursorX - 6, this.cursorY);
      ctx.moveTo(this.cursorX + 6, this.cursorY);
      ctx.lineTo(this.cursorX + 15, this.cursorY);
      ctx.moveTo(this.cursorX, this.cursorY - 15);
      ctx.lineTo(this.cursorX, this.cursorY - 6);
      ctx.moveTo(this.cursorX, this.cursorY + 6);
      ctx.lineTo(this.cursorX, this.cursorY + 15);
      ctx.stroke();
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
        ctx.arc(v.x, v.y, v.radius * (1.15 - v.alpha * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = `${v.color}66`;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.radius * (1.1 - v.alpha * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPlatforms(ctx: CanvasRenderingContext2D): void {
    const sorted = [...PLATFORMS].sort((a, b) => a.elevation - b.elevation);
    for (const pl of sorted) {
      const depth = pl.elevation * 8;
      const topY = pl.y - depth * 0.65;

      const palette =
        pl.elevation === 3
          ? { top: "#283c59", border: "#fbbf24", side: "#0f1928", glow: "rgba(251,191,36,0.22)", label: "ĐỈNH • CAO +15%" }
          : pl.elevation === 2
            ? { top: "#22344f", border: "#38bdf8", side: "#0e1726", glow: "rgba(56,189,248,0.18)", label: "BẬC 2" }
            : { top: "#1b2a41", border: "#64748b", side: "#0b1220", glow: "rgba(148,163,184,0.12)", label: "BẬC 1" };

      ctx.save();
      // Drop shadow on ground below stone step
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.roundRect(pl.x + 4, pl.y + 5, pl.w, pl.h, 10);
      ctx.fill();

      // Cliff side wall
      ctx.fillStyle = palette.side;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(pl.x, topY, pl.w, pl.h + depth * 0.65, 10);
      ctx.fill();
      ctx.stroke();

      // Subtle stone brick lines on front cliff face
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.beginPath();
      for (let bx = pl.x + 24; bx < pl.x + pl.w - 10; bx += 28) {
        ctx.moveTo(bx, topY + pl.h);
        ctx.lineTo(bx, pl.y + pl.h);
      }
      ctx.stroke();

      // Top raised stone deck
      ctx.fillStyle = palette.top;
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = pl.elevation === 3 ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.roundRect(pl.x, topY, pl.w, pl.h, 10);
      ctx.fill();
      ctx.stroke();

      // Inner arcane rim glow
      ctx.strokeStyle = palette.glow;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(pl.x + 4, topY + 4, pl.w - 8, pl.h - 8, 7);
      ctx.stroke();

      // Tier label etched into stone
      ctx.fillStyle = pl.elevation === 3 ? "rgba(253,224,71,0.75)" : "rgba(203,213,225,0.45)";
      ctx.font = pl.elevation === 3 ? "bold 11px Cascadia Code, monospace" : "bold 10px Cascadia Code, monospace";
      ctx.textAlign = "center";
      ctx.fillText(palette.label, pl.x + pl.w / 2, topY + pl.h / 2 + 4);
      ctx.restore();
    }
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    f: RenderFighter,
    fx: number,
    fy: number,
    fz: number,
    angle: number,
    isSelf: boolean,
  ): void {
    const drawY = fy - fz * ELEV_SCALE;

    // Ground contact shadow (shrinks slightly the higher you jump!)
    const shadowScale = Math.max(0.55, 1 - fz / 180);
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(fx, fy + 4, f.radius * shadowScale, f.radius * 0.55 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dash afterimages
    if (f.dashTrail.length > 0) {
      f.dashTrail.forEach((pt, idx) => {
        ctx.save();
        ctx.globalAlpha = ((idx + 1) / (f.dashTrail.length + 1)) * 0.35;
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y - fz * ELEV_SCALE, f.radius * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // Thin aim line for self
    if (isSelf && !f.isDummy) {
      ctx.save();
      ctx.strokeStyle = "rgba(226, 232, 240, 0.25)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(fx, drawY);
      ctx.lineTo(this.cursorX, this.cursorY);
      ctx.stroke();
      ctx.restore();
    }

    // Shield ring
    if (f.shield > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(241, 245, 249, 0.88)";
      ctx.fillStyle = "rgba(241, 245, 249, 0.14)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx, drawY, f.radius + 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Fighter circular portrait token
    ctx.save();
    ctx.globalAlpha = f.hp <= 0 ? 0.3 : 1;

    // Direction pointer cone behind avatar rim
    if (!f.isDummy) {
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.moveTo(
        fx + Math.cos(angle) * (f.radius + 11),
        drawY + Math.sin(angle) * (f.radius + 11),
      );
      ctx.lineTo(
        fx + Math.cos(angle + 0.35) * (f.radius - 1),
        drawY + Math.sin(angle + 0.35) * (f.radius - 1),
      );
      ctx.lineTo(
        fx + Math.cos(angle - 0.35) * (f.radius - 1),
        drawY + Math.sin(angle - 0.35) * (f.radius - 1),
      );
      ctx.closePath();
      ctx.fill();
    }

    const avatar = f.isDummy ? null : this.getAvatarImage(f.name);
    ctx.beginPath();
    ctx.arc(fx, drawY, f.radius, 0, Math.PI * 2);
    ctx.closePath();

    if (avatar) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(avatar, fx - f.radius, drawY - f.radius, f.radius * 2, f.radius * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = f.isDummy ? "#334155" : f.color;
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(f.isDummy ? "DM" : getFighterInitials(f.name), fx, drawY + 1);
    }

    // Crisp rim border
    ctx.strokeStyle = f.iframe ? "#ffffff" : f.overloaded ? "#ef4444" : f.color;
    ctx.lineWidth = f.iframe ? 4 : 3;
    ctx.beginPath();
    ctx.arc(fx, drawY, f.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Overhead name & cast bar & statuses
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(f.name, fx, drawY - f.radius - 16);

    if (f.castProgress > 0) {
      const bw = 54;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(fx - bw / 2, drawY - f.radius - 11, bw, 5);
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(fx - bw / 2, drawY - f.radius - 11, bw * f.castProgress, 5);
    }

    const tags: string[] = [];
    if (f.elevation >= 3) tags.push("CAO +15%");
    else if (f.elevation > 0) tags.push(`BẬC ${f.elevation}`);
    if (!f.grounded) tags.push("NHẢY");
    if (f.overloaded) tags.push("QUÁ TẢI CPU");
    else if (f.stunned) tags.push("STUN");
    if (f.stunImmune) tags.push("MIỄN CHOÁNG");
    if (f.slowed) tags.push("SLOW");
    if (f.empowered) tags.push("CƯỜNG HÓA");
    for (const m of f.marks) {
      tags.push(`${m.tag}:${m.stacks}`);
    }

    if (tags.length > 0) {
      ctx.font = "bold 10px Cascadia Code, monospace";
      ctx.fillStyle = f.overloaded ? "#fca5a5" : f.stunned ? "#fde047" : "#bae6fd";
      ctx.fillText(tags.join(" • "), fx, drawY + f.radius + 16);
    }
    ctx.restore();
  }
}
