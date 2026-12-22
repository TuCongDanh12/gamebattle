import {
  ARENA_CENTER,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PILLARS,
  type RenderFighter,
  type RenderState,
  type UserSlot,
} from "@arena/shared";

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

export class CanvasRenderer {
  private history: SnapshotEntry[] = [];
  private cursorX = ARENA_WIDTH / 2;
  private cursorY = ARENA_HEIGHT / 2;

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

    // Arena floor
    ctx.fillStyle = "#0b1222";
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Subtle tactical grid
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

    // Center line & circle
    ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ARENA_WIDTH / 2, 0);
    ctx.lineTo(ARENA_WIDTH / 2, ARENA_HEIGHT);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ARENA_CENTER.x, ARENA_CENTER.y, 80, 0, Math.PI * 2);
    ctx.stroke();

    if (this.history.length === 0) return;

    const latest = this.history[this.history.length - 1];
    const prev = this.history.length >= 2 ? this.history[this.history.length - 2] : latest;
    const span = Math.max(16, latest.receivedAt - prev.receivedAt);
    // ~33ms interpolation buffer for smooth 60 FPS motion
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
      ctx.fillStyle = "rgba(239, 68, 68, 0.18)";
      ctx.fill("evenodd");
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ARENA_CENTER.x, ARENA_CENTER.y, zr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Traps (owner sees crisp, enemy sees dim opacity 0.22, spectator 0.55)
    for (const trap of st.traps) {
      const alpha =
        mySlot === "SPECTATOR"
          ? 0.55
          : trap.ownerSlot === mySlot
            ? 0.95
            : 0.22;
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
        // Growing inner circle telegraphing explosion timing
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

    // Pillars (4 symmetric obstacles)
    for (const p of PILLARS) {
      ctx.save();
      const grad = ctx.createRadialGradient(p.x - 10, p.y - 10, 6, p.x, p.y, p.radius);
      grad.addColorStop(0, "#334155");
      grad.addColorStop(1, "#1e293b");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Summons (polygon + mini HP bar)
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
      // Mini HP bar
      const bw = 28;
      const ratio = Math.max(0, Math.min(1, s.hp / s.maxHp));
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(sx - bw / 2, sy - s.radius - 10, bw, 4);
      ctx.fillStyle = "#34d399";
      ctx.fillRect(sx - bw / 2, sy - s.radius - 10, bw * ratio, 4);
      ctx.restore();
    }

    // Projectiles + trail
    for (const proj of st.projectiles) {
      const prevP = prevSt.projectiles.find((pp) => pp.id === proj.id);
      const px = prevP ? lerp(prevP.x, proj.x, t) : proj.x;
      const py = prevP ? lerp(prevP.y, proj.y, t) : proj.y;
      const speedLen = Math.hypot(proj.vx, proj.vy) || 1;
      const tx = px - (proj.vx / speedLen) * 20;
      const ty = py - (proj.vy / speedLen) * 20;

      ctx.save();
      ctx.strokeStyle = `${proj.color}66`;
      ctx.lineWidth = proj.radius * 1.1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.fillStyle = proj.color;
      ctx.beginPath();
      ctx.arc(px, py, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      if (proj.wallPass || proj.piercing) {
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Fighters
    for (const slot of ["coder1", "coder2"] as const) {
      const f = st.fighters[slot];
      const pf = prevSt.fighters[slot];
      const fx = lerp(pf.x, f.x, t);
      const fy = lerp(pf.y, f.y, t);
      const angle = lerpAngle(pf.aimAngle, f.aimAngle, t);
      this.drawFighter(ctx, f, fx, fy, angle, slot === mySlot);
    }

    // Aim crosshair for active player
    if (mySlot !== "SPECTATOR") {
      ctx.save();
      ctx.strokeStyle = "rgba(248, 250, 252, 0.7)";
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

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    f: RenderFighter,
    fx: number,
    fy: number,
    angle: number,
    isSelf: boolean,
  ): void {
    // Dash afterimages
    if (f.dashTrail.length > 0) {
      f.dashTrail.forEach((pt, idx) => {
        ctx.save();
        ctx.globalAlpha = ((idx + 1) / (f.dashTrail.length + 1)) * 0.35;
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, f.radius * 0.85, 0, Math.PI * 2);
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
      ctx.moveTo(fx, fy);
      ctx.lineTo(this.cursorX, this.cursorY);
      ctx.stroke();
      ctx.restore();
    }

    // Shield ring
    if (f.shield > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(241, 245, 249, 0.85)";
      ctx.fillStyle = "rgba(241, 245, 249, 0.12)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx, fy, f.radius + 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Fighter body
    ctx.save();
    ctx.globalAlpha = f.hp <= 0 ? 0.3 : 1;
    ctx.fillStyle = f.color;
    ctx.strokeStyle = f.iframe ? "#ffffff" : f.overloaded ? "#ef4444" : "#0f172a";
    ctx.lineWidth = f.iframe ? 4 : 3;
    ctx.beginPath();
    ctx.arc(fx, fy, f.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Direction barrel
    if (!f.isDummy) {
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(fx + Math.cos(angle) * 8, fy + Math.sin(angle) * 8);
      ctx.lineTo(fx + Math.cos(angle) * (f.radius + 8), fy + Math.sin(angle) * (f.radius + 8));
      ctx.stroke();
    }
    ctx.restore();

    // Overhead name & cast bar & statuses
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(f.name, fx, fy - f.radius - 16);

    if (f.castProgress > 0) {
      const bw = 54;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(fx - bw / 2, fy - f.radius - 11, bw, 5);
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(fx - bw / 2, fy - f.radius - 11, bw * f.castProgress, 5);
    }

    const tags: string[] = [];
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
      ctx.fillText(tags.join(" • "), fx, fy + f.radius + 16);
    }
    ctx.restore();
  }
}
