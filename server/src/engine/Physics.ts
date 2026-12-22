import {
  CAST_MOVE_SPEED_MULTIPLIER,
  DOUBLE_JUMP_VELOCITY,
  FAST_FALL_MULTIPLIER,
  GROUND_Y,
  JUMP_GRAVITY,
  JUMP_VELOCITY,
  STAGE_LEFT_X,
  STAGE_RIGHT_X,
} from "@arena/shared";
import { ArenaMap } from "./ArenaMap.js";
import type { FighterEntity } from "./types.js";

export const Physics = {
  circlesOverlap(
    ax: number,
    ay: number,
    ar: number,
    bx: number,
    by: number,
    br: number,
  ): boolean {
    const dx = ax - bx;
    const dy = ay - by;
    const r = ar + br;
    return dx * dx + dy * dy <= r * r;
  },

  effectiveMoveSpeed(fighter: FighterEntity): number {
    let speed = fighter.moveSpeed;
    if (fighter.slowTimer > 0) {
      speed *= Math.max(0.2, 1 - fighter.slowRatio);
    }
    if (fighter.speedBoostTimer > 0) {
      speed *= 1 + fighter.speedBoostRatio;
    }
    if (fighter.castTimer > 0) {
      speed *= CAST_MOVE_SPEED_MULTIPLIER;
    }
    return speed;
  },

  resolvePosition(x: number, y: number, radius: number): { x: number; y: number } {
    const afterPillars = ArenaMap.resolvePillarCollision(x, y, radius);
    return ArenaMap.clampToArena(afterPillars.x, afterPillars.y, radius);
  },

  moveFighter(fighter: FighterEntity, moveX: number, _moveY: number, dt: number): void {
    const speed = Physics.effectiveMoveSpeed(fighter);
    fighter.vx = moveX * speed;
    if (moveX > 0) fighter.facing = 1;
    else if (moveX < 0) fighter.facing = -1;

    const nextX = fighter.x + fighter.vx * dt;
    fighter.x = Math.max(STAGE_LEFT_X + fighter.radius, Math.min(STAGE_RIGHT_X - fighter.radius, nextX));
  },

  tryJump(fighter: FighterEntity): "ground" | "double" | null {
    if (fighter.grounded) {
      fighter.vy = -JUMP_VELOCITY;
      fighter.grounded = false;
      fighter.jumpsRemaining = 1;
      fighter.elevation = 0;
      return "ground";
    }
    if (fighter.jumpsRemaining > 0) {
      fighter.vy = -DOUBLE_JUMP_VELOCITY;
      fighter.jumpsRemaining -= 1;
      return "double";
    }
    return null;
  },

  applyGravity(fighter: FighterEntity, dt: number, holdDown = false): void {
    if (fighter.dropThroughTimer > 0) {
      fighter.dropThroughTimer = Math.max(0, fighter.dropThroughTimer - dt);
    }

    // Drop through one-way elevated platform when holding ArrowDown
    if (holdDown && fighter.grounded && fighter.elevation > 0) {
      fighter.dropThroughTimer = 0.22;
      fighter.grounded = false;
      fighter.elevation = 0;
      fighter.y += 4;
      fighter.vy = 140;
    }

    const prevY = fighter.y;

    // Check if walked off a platform edge
    if (fighter.grounded && fighter.y < GROUND_Y - 1) {
      const stillOnPlatform = ArenaMap.getElevationAt(fighter.x, fighter.y);
      if (stillOnPlatform === 0) {
        fighter.grounded = false;
        fighter.elevation = 0;
      }
    }

    if (!fighter.grounded || fighter.vy !== 0) {
      const grav = holdDown && fighter.vy > 0 ? JUMP_GRAVITY * FAST_FALL_MULTIPLIER : JUMP_GRAVITY;
      fighter.vy = Math.min(920, fighter.vy + grav * dt);
      const nextY = fighter.y + fighter.vy * dt;

      // One-way platform landing while falling
      if (fighter.vy >= 0 && fighter.dropThroughTimer <= 0) {
        const landed = ArenaMap.findPlatformAt(fighter.x, prevY, nextY);
        if (landed) {
          fighter.y = landed.y;
          fighter.vy = 0;
          fighter.grounded = true;
          fighter.elevation = landed.elevation;
          fighter.jumpsRemaining = 2;
          fighter.z = 0;
          return;
        }
      }

      // Solid ground floor landing
      if (nextY >= GROUND_Y) {
        fighter.y = GROUND_Y;
        fighter.vy = 0;
        fighter.grounded = true;
        fighter.elevation = 0;
        fighter.jumpsRemaining = 2;
        fighter.z = 0;
        return;
      }

      fighter.y = Math.max(40, nextY);
      fighter.grounded = false;
    }
    fighter.z = Math.max(0, Math.round(GROUND_Y - fighter.y));
  },

  applyKnockback(fighter: FighterEntity, dt: number): void {
    if (fighter.knockbackTimer <= 0) return;
    const ratio = Math.max(0, Math.min(1, fighter.knockbackTimer / 0.2));
    const next = Physics.resolvePosition(
      fighter.x + fighter.knockbackVx * ratio * dt,
      fighter.y + fighter.knockbackVy * ratio * dt * 0.45,
      fighter.radius,
    );
    fighter.x = next.x;
    fighter.y = next.y;
    fighter.knockbackTimer = Math.max(0, fighter.knockbackTimer - dt);
    if (fighter.knockbackTimer <= 0) {
      fighter.knockbackVx = 0;
      fighter.knockbackVy = 0;
    }
  },

  pullToward(
    target: FighterEntity,
    originX: number,
    originY: number,
    pullDist: number,
  ): void {
    const dx = originX - target.x;
    const dy = originY - target.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6 || pullDist <= 0) return;
    const step = Math.min(pullDist, dist);
    const next = Physics.resolvePosition(
      target.x + (dx / dist) * step,
      target.y,
      target.radius,
    );
    target.x = next.x;
    target.y = next.y;
  },
};
