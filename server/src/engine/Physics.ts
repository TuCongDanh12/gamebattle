import {
  CAST_MOVE_SPEED_MULTIPLIER,
  HEIGHT_PER_TIER,
  JUMP_GRAVITY,
  JUMP_VELOCITY,
  STEP_UP_TOLERANCE,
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

  canStepOnto(fighterZ: number, x: number, y: number): boolean {
    const targetGroundZ = ArenaMap.getGroundZAt(x, y);
    return fighterZ + STEP_UP_TOLERANCE >= targetGroundZ;
  },

  moveFighter(fighter: FighterEntity, moveX: number, moveY: number, dt: number): void {
    if (moveX === 0 && moveY === 0) return;
    const len = Math.hypot(moveX, moveY);
    const nx = moveX / len;
    const ny = moveY / len;
    const speed = Physics.effectiveMoveSpeed(fighter);
    const target = Physics.resolvePosition(
      fighter.x + nx * speed * dt,
      fighter.y + ny * speed * dt,
      fighter.radius,
    );
    // Allow walking onto same/lower tiers or stepping up while jumping; block cliffs cleanly per axis
    if (Physics.canStepOnto(fighter.z, target.x, target.y)) {
      fighter.x = target.x;
      fighter.y = target.y;
    } else if (Physics.canStepOnto(fighter.z, target.x, fighter.y)) {
      fighter.x = target.x;
    } else if (Physics.canStepOnto(fighter.z, fighter.x, target.y)) {
      fighter.y = target.y;
    }
  },

  tryJump(fighter: FighterEntity): boolean {
    const groundZ = ArenaMap.getGroundZAt(fighter.x, fighter.y);
    if (fighter.z <= groundZ + 1 && fighter.vz <= 0) {
      fighter.vz = JUMP_VELOCITY;
      return true;
    }
    return false;
  },

  applyGravity(fighter: FighterEntity, dt: number): void {
    const groundElev = ArenaMap.getElevationAt(fighter.x, fighter.y);
    const groundZ = groundElev * HEIGHT_PER_TIER;
    if (fighter.z > groundZ || fighter.vz > 0) {
      fighter.vz -= JUMP_GRAVITY * dt;
      fighter.z += fighter.vz * dt;
      if (fighter.z <= groundZ) {
        fighter.z = groundZ;
        fighter.vz = 0;
        fighter.elevation = groundElev;
      } else {
        fighter.elevation = Math.floor((fighter.z + 4) / HEIGHT_PER_TIER);
      }
    } else {
      fighter.z = groundZ;
      fighter.vz = 0;
      fighter.elevation = groundElev;
    }
  },

  applyKnockback(fighter: FighterEntity, dt: number): void {
    if (fighter.knockbackTimer <= 0) return;
    const ratio = fighter.knockbackTimer / 0.2;
    const factor = Math.max(0, Math.min(1, ratio));
    const next = Physics.resolvePosition(
      fighter.x + fighter.knockbackVx * factor * dt,
      fighter.y + fighter.knockbackVy * factor * dt,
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
    const stepCount = 6;
    const step = Math.min(pullDist, dist) / stepCount;
    const nx = dx / dist;
    const ny = dy / dist;
    let cx = target.x;
    let cy = target.y;
    for (let i = 0; i < stepCount; i++) {
      const next = Physics.resolvePosition(cx + nx * step, cy + ny * step, target.radius);
      cx = next.x;
      cy = next.y;
    }
    target.x = cx;
    target.y = cy;
  },
};
