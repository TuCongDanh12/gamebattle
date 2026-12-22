import {
  HARD_CAPS,
  MARK_BONUS_DAMAGE_CAP,
  MARK_BONUS_DAMAGE_PER_STACK,
  MARK_MAX_DURATION_SEC,
  MARK_MAX_STACKS,
  MARK_MIN_DURATION_SEC,
  MARK_PULL_CAP,
  MARK_PULL_PER_STACK,
  MARK_REDUCE_CD_CAP,
  MARK_REDUCE_CD_PER_STACK,
  MAX_ENTITIES_PER_FIGHTER,
  MAX_VFX,
  REDUCE_CD_CAP_SEC,
  STEER_MAX_RAD,
  type SkillCommand,
  type UserSlot,
} from "@arena/shared";
import { Physics } from "./Physics.js";
import type {
  CommandContext,
  EngineWorldState,
  FighterEntity,
  ProjectileEntity,
} from "./types.js";

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function countOwnerEntities(world: EngineWorldState, ownerSlot: UserSlot): number {
  let count = 0;
  for (const p of world.projectiles) if (p.ownerSlot === ownerSlot) count++;
  for (const t of world.traps) if (t.ownerSlot === ownerSlot) count++;
  for (const s of world.summons) if (s.ownerSlot === ownerSlot) count++;
  return count;
}

export class CommandProcessor {
  public applyCommands(
    world: EngineWorldState,
    owner: FighterEntity,
    enemy: FighterEntity,
    ctx: CommandContext,
    commands: SkillCommand[],
  ): { bonusDamage: number; projectileReplaced: boolean } {
    let bonusDamage = 0;
    let projectileReplaced = false;

    for (const cmd of commands) {
      switch (cmd.type) {
        case "steerTowards": {
          if (ctx.hookType !== "onProjectileTick" || !ctx.projectile || projectileReplaced) break;
          if (!Number.isFinite(cmd.target.x) || !Number.isFinite(cmd.target.y)) break;
          const p = ctx.projectile;
          const desired = Math.atan2(cmd.target.y - p.y, cmd.target.x - p.x);
          const diff = clamp(normalizeAngle(desired - p.angle), -STEER_MAX_RAD, STEER_MAX_RAD);
          p.angle = normalizeAngle(p.angle + diff);
          p.vx = Math.cos(p.angle) * p.speed;
          p.vy = Math.sin(p.angle) * p.speed;
          break;
        }
        case "steerAngle": {
          if (ctx.hookType !== "onProjectileTick" || !ctx.projectile || projectileReplaced) break;
          if (!Number.isFinite(cmd.deltaRad)) break;
          const p = ctx.projectile;
          const diff = clamp(cmd.deltaRad, -STEER_MAX_RAD, STEER_MAX_RAD);
          p.angle = normalizeAngle(p.angle + diff);
          p.vx = Math.cos(p.angle) * p.speed;
          p.vy = Math.sin(p.angle) * p.speed;
          break;
        }
        case "split": {
          if (ctx.hookType !== "onProjectileTick" || !ctx.projectile || projectileReplaced) break;
          const p = ctx.projectile;
          if (p.splitCount > 0) break;
          const count = cmd.count === 3 ? 3 : cmd.count === 2 ? 2 : 0;
          if (count === 0) break;
          const existing = countOwnerEntities(world, owner.slot);
          // Replacing parent removes 1 and adds `count`
          if (existing >= MAX_ENTITIES_PER_FIGHTER) break;
          const anglesDeg = count === 2 ? [-25, 25] : [-30, 0, 30];
          const childDamage = p.damage / count;
          const childRadius = Math.max(4, p.radius * 0.75);
          const children: ProjectileEntity[] = anglesDeg.map((deg) => {
            const angle = normalizeAngle(p.angle + (deg * Math.PI) / 180);
            return {
              id: `p_${world.nextEntityId++}`,
              ownerSlot: p.ownerSlot,
              slot: p.slot,
              castId: p.castId,
              x: p.x,
              y: p.y,
              z: p.z,
              vx: Math.cos(angle) * p.speed,
              vy: Math.sin(angle) * p.speed,
              angle,
              speed: p.speed,
              radius: childRadius,
              damage: childDamage,
              color: p.color,
              age: p.age,
              maxDuration: p.maxDuration,
              homing: p.homing,
              piercing: p.piercing,
              wallPass: p.wallPass,
              splitCount: 1,
              hasHooks: false, // Children never inherit hooks
              effects: p.effects,
              hitTargets: new Set(),
            };
          });
          const idx = world.projectiles.indexOf(p);
          if (idx !== -1) {
            world.projectiles.splice(idx, 1, ...children);
            projectileReplaced = true;
          }
          break;
        }
        case "addMark": {
          if (ctx.hookType !== "onHit" || ctx.isSummonTarget) break;
          const tag = String(cmd.tag).trim().slice(0, 24);
          if (!tag || !Number.isFinite(cmd.durationSec)) break;
          const duration = clamp(cmd.durationSec, MARK_MIN_DURATION_SEC, MARK_MAX_DURATION_SEC);
          const current = enemy.marks.get(tag);
          if (current) {
            current.stacks = Math.min(MARK_MAX_STACKS, current.stacks + 1);
            current.remaining = Math.max(current.remaining, duration);
          } else {
            enemy.marks.set(tag, { stacks: 1, remaining: duration });
          }
          break;
        }
        case "consumeMark": {
          if (ctx.hookType !== "onHit" || ctx.isSummonTarget) break;
          const tag = String(cmd.tag).trim().slice(0, 24);
          const current = enemy.marks.get(tag);
          if (!current || current.stacks <= 0) break;
          const n = Math.min(MARK_MAX_STACKS, current.stacks);
          enemy.marks.delete(tag);
          if (cmd.effect === "BONUS_DAMAGE") {
            bonusDamage += Math.min(MARK_BONUS_DAMAGE_CAP, n * MARK_BONUS_DAMAGE_PER_STACK);
          } else if (cmd.effect === "PULL") {
            const dist = Math.min(MARK_PULL_CAP, n * MARK_PULL_PER_STACK);
            Physics.pullToward(enemy, owner.x, owner.y, dist);
          } else if (cmd.effect === "REDUCE_CD") {
            const red = Math.min(MARK_REDUCE_CD_CAP, n * MARK_REDUCE_CD_PER_STACK);
            for (let i = 0; i < 4; i++) {
              owner.cooldowns[i] = Math.max(0, owner.cooldowns[i] - red);
            }
          }
          break;
        }
        case "reduceCooldown": {
          if (ctx.hookType !== "onCast" && ctx.hookType !== "onHit") break;
          if (owner.reducedCastIds.has(ctx.castId)) break;
          if (cmd.slot < 0 || cmd.slot > 3 || !Number.isFinite(cmd.sec)) break;
          const sec = clamp(cmd.sec, 0, REDUCE_CD_CAP_SEC);
          owner.cooldowns[cmd.slot] = Math.max(0, owner.cooldowns[cmd.slot] - sec);
          owner.reducedCastIds.add(ctx.castId);
          break;
        }
        case "spawnVfx": {
          if (world.vfx.length >= MAX_VFX) break;
          const v = cmd.vfx;
          if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) break;
          const radius = clamp(
            Number.isFinite(v.radius) ? v.radius : 16,
            HARD_CAPS.vfx.radiusMin,
            HARD_CAPS.vfx.radiusMax,
          );
          const duration = clamp(
            Number.isFinite(v.duration) ? v.duration : 0.2,
            HARD_CAPS.vfx.durationMin,
            HARD_CAPS.vfx.durationMax,
          );
          const color = /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : owner.color;
          const kind =
            v.kind === "ring" || v.kind === "burst" || v.kind === "spark" || v.kind === "hit"
              ? v.kind
              : "ring";
          world.vfx.push({
            id: `v_${world.nextEntityId++}`,
            x: v.x,
            y: v.y,
            radius,
            color,
            age: 0,
            duration,
            kind,
          });
          break;
        }
      }
    }

    return { bonusDamage, projectileReplaced };
  }
}
