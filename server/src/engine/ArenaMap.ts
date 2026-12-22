import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  GROUND_Y,
  HEIGHT_PER_TIER,
  PILLARS,
  PLATFORMS,
  STAGE_LEFT_X,
  STAGE_RIGHT_X,
  type PlatformDef,
} from "@arena/shared";

export interface Point {
  x: number;
  y: number;
}

export const ArenaMap = {
  findPlatformAt(x: number, prevFeetY: number, nextFeetY: number): PlatformDef | null {
    for (const pl of PLATFORMS) {
      if (x >= pl.x - 14 && x <= pl.x + pl.w + 14) {
        if (prevFeetY <= pl.y + 10 && nextFeetY >= pl.y) {
          return pl;
        }
      }
    }
    return null;
  },

  getElevationAt(x: number, y: number): number {
    for (const pl of PLATFORMS) {
      if (x >= pl.x - 14 && x <= pl.x + pl.w + 14 && Math.abs(y - pl.y) <= 10) {
        return pl.elevation;
      }
    }
    return 0;
  },

  getGroundZAt(x: number, y: number): number {
    return ArenaMap.getElevationAt(x, y) * HEIGHT_PER_TIER;
  },

  clampToArena(x: number, y: number, radius: number): Point {
    return {
      x: Math.max(STAGE_LEFT_X + radius, Math.min(STAGE_RIGHT_X - radius, x)),
      y: Math.max(radius, Math.min(GROUND_Y, y)),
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

  resolvePillarCollision(x: number, y: number, _radius: number): Point {
    let rx = x;
    let ry = y;
    for (const p of PILLARS) {
      const dx = rx - p.x;
      const dy = ry - p.y;
      const minDist = p.radius + _radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 1;
        rx = p.x + (dx / dist) * minDist;
        ry = p.y + (dy / dist) * minDist;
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
