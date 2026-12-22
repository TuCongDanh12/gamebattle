import { ARENA_WIDTH, ARENA_HEIGHT, HEIGHT_PER_TIER, PILLARS, PLATFORMS } from "@arena/shared";

export interface Point {
  x: number;
  y: number;
}

export const ArenaMap = {
  getElevationAt(x: number, y: number): number {
    let best = 0;
    for (const pl of PLATFORMS) {
      if (x >= pl.x && x <= pl.x + pl.w && y >= pl.y && y <= pl.y + pl.h) {
        if (pl.elevation > best) best = pl.elevation;
      }
    }
    return best;
  },

  getGroundZAt(x: number, y: number): number {
    return ArenaMap.getElevationAt(x, y) * HEIGHT_PER_TIER;
  },

  clampToArena(x: number, y: number, radius: number): Point {
    return {
      x: Math.max(radius, Math.min(ARENA_WIDTH - radius, x)),
      y: Math.max(radius, Math.min(ARENA_HEIGHT - radius, y)),
    };
  },

  isOutOfBounds(x: number, y: number, radius: number): boolean {
    return (
      x - radius < 0 ||
      x + radius > ARENA_WIDTH ||
      y - radius < 0 ||
      y + radius > ARENA_HEIGHT
    );
  },

  resolvePillarCollision(x: number, y: number, radius: number): Point {
    let rx = x;
    let ry = y;
    for (const p of PILLARS) {
      const dx = rx - p.x;
      const dy = ry - p.y;
      const minDist = p.radius + radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist < 1e-6) {
          rx = p.x + minDist;
          ry = p.y;
        } else {
          const nx = dx / dist;
          const ny = dy / dist;
          rx = p.x + nx * minDist;
          ry = p.y + ny * minDist;
        }
      }
    }
    return { x: rx, y: ry };
  },

  hitsPillar(x: number, y: number, radius: number): boolean {
    for (const p of PILLARS) {
      const dx = x - p.x;
      const dy = y - p.y;
      const minDist = p.radius + radius;
      if (dx * dx + dy * dy <= minDist * minDist) {
        return true;
      }
    }
    return false;
  },

  clampDistance(ox: number, oy: number, tx: number, ty: number, maxDist: number): Point {
    const dx = tx - ox;
    const dy = ty - oy;
    const dist = Math.hypot(dx, dy);
    if (dist <= maxDist || dist < 1e-6) {
      return { x: tx, y: ty };
    }
    return {
      x: ox + (dx / dist) * maxDist,
      y: oy + (dy / dist) * maxDist,
    };
  },
};
