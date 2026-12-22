import vm from "node:vm";
import { parentPort, workerData } from "node:worker_threads";
import { performance } from "node:perf_hooks";
import {
  defineSkill,
  defineFighter,
  isVerifiedFighter,
  extractFighterSummary,
  deepFreeze,
  INIT_SANDBOX_TIMEOUT_MS,
  HOOK_HARD_MS,
  type VerifiedFighter,
  type SkillCommand,
  type HookBatchRequest,
  type HookBatchResponse,
  type HookInvocationResult,
  type SkillCommandAPI,
  type HookContext,
  type VfxCommandInput,
} from "@arena/shared";

interface WorkerInitData {
  compiledJs: string;
  initTimeoutMs?: number;
}

if (!parentPort) {
  throw new Error("sandboxWorker phải chạy bên trong worker_threads");
}

const port = parentPort;
const initData = workerData as WorkerInitData;

let loadedFighter: VerifiedFighter | null = null;
let vmContext: vm.Context | null = null;
let pendingCall: { fn: (ctx: HookContext) => void; ctx: HookContext } | null = null;

function createSafeMath(): Record<string, unknown> {
  const safe: Record<string, unknown> = Object.create(null);
  for (const key of Object.getOwnPropertyNames(Math)) {
    safe[key] = (Math as unknown as Record<string, unknown>)[key];
  }
  return Object.freeze(safe);
}

function makeCommandRecorder(buffer: SkillCommand[]): SkillCommandAPI {
  const api = Object.create(null) as SkillCommandAPI;
  api.steerTowards = (target: { x: number; y: number }) => {
    if (target && typeof target.x === "number" && typeof target.y === "number") {
      buffer.push({ type: "steerTowards", target: { x: target.x, y: target.y } });
    }
  };
  api.steerAngle = (deltaRad: number) => {
    if (typeof deltaRad === "number") {
      buffer.push({ type: "steerAngle", deltaRad });
    }
  };
  api.split = (count: 2 | 3) => {
    if (count === 2 || count === 3) {
      buffer.push({ type: "split", count });
    }
  };
  api.addMark = (tag: string, durationSec: number) => {
    if (typeof tag === "string" && typeof durationSec === "number") {
      buffer.push({ type: "addMark", tag, durationSec });
    }
  };
  api.consumeMark = (tag: string, effect: "BONUS_DAMAGE" | "PULL" | "REDUCE_CD") => {
    if (
      typeof tag === "string" &&
      (effect === "BONUS_DAMAGE" || effect === "PULL" || effect === "REDUCE_CD")
    ) {
      buffer.push({ type: "consumeMark", tag, effect });
    }
  };
  api.reduceCooldown = (slot: 0 | 1 | 2 | 3, sec: number) => {
    if (
      (slot === 0 || slot === 1 || slot === 2 || slot === 3) &&
      typeof sec === "number"
    ) {
      buffer.push({ type: "reduceCooldown", slot, sec });
    }
  };
  api.spawnVfx = (vfx: VfxCommandInput) => {
    if (vfx && typeof vfx === "object") {
      buffer.push({
        type: "spawnVfx",
        vfx: {
          x: Number(vfx.x),
          y: Number(vfx.y),
          radius: Number(vfx.radius),
          color: String(vfx.color),
          duration: Number(vfx.duration),
          kind: vfx.kind,
        },
      });
    }
  };
  return Object.freeze(api);
}

function initialize(): void {
  const sdkShim = Object.freeze({
    defineSkill,
    defineFighter,
  });
  const cjsExports = Object.create(null);
  const cjsModule = Object.create(null);
  cjsModule.exports = cjsExports;

  const sandbox = Object.create(null);
  sandbox.Math = createSafeMath();
  sandbox.defineSkill = defineSkill;
  sandbox.defineFighter = defineFighter;
  sandbox.__invokePending = () => {
    if (pendingCall) {
      pendingCall.fn(pendingCall.ctx);
    }
  };
  sandbox.module = cjsModule;
  sandbox.exports = cjsExports;
  sandbox.require = (id: string) => {
    if (id === "@arena/sdk") return sdkShim;
    throw new Error(`Không được phép nạp module "${id}" trong Sandbox`);
  };

  vmContext = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  });

  const timeoutMs = initData.initTimeoutMs ?? INIT_SANDBOX_TIMEOUT_MS;
  const wrapped = `"use strict";\n${initData.compiledJs}\n`;
  vm.runInContext(wrapped, vmContext, {
    filename: "fighter.js",
    timeout: timeoutMs,
  });

  const exported = cjsModule.exports?.default ?? cjsModule.exports;
  if (!isVerifiedFighter(exported)) {
    throw new Error(
      "Mã nguồn không xuất ra nhân vật hợp lệ từ `export default defineFighter(...)`",
    );
  }

  // Freeze host prototypes inside the isolated worker thread to mitigate prototype pollution
  Object.freeze(Object.prototype);
  Object.freeze(Function.prototype);
  Object.freeze(Array.prototype);

  loadedFighter = exported;
  const summary = extractFighterSummary(exported);
  port.postMessage({ type: "INIT_OK", summary });
}

try {
  initialize();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  port.postMessage({ type: "INIT_ERR", errors: [message] });
}

port.on("message", (msg: { type: string } & HookBatchRequest) => {
  if (msg.type !== "HOOK_BATCH" || !loadedFighter || !vmContext) {
    return;
  }

  const start = performance.now();
  const results: HookInvocationResult[] = [];

  for (const inv of msg.invocations) {
    const skill = loadedFighter.skills[inv.slot];
    const fn = skill?.hooks?.[inv.hookType];
    const commands: SkillCommand[] = [];

    if (!fn) {
      results.push({ hookId: inv.hookId, commands });
      continue;
    }

    const frozenSnapshot = deepFreeze(structuredClone(inv.snapshot));
    const frozenAim = deepFreeze({ x: inv.aim.x, y: inv.aim.y });
    const ctx: HookContext = Object.freeze({
      snapshot: frozenSnapshot,
      tick: inv.tick,
      aim: frozenAim,
      cmd: makeCommandRecorder(commands),
    });

    try {
      pendingCall = { fn, ctx };
      vm.runInContext("__invokePending()", vmContext, {
        filename: "hook.js",
        timeout: HOOK_HARD_MS,
      });
      results.push({ hookId: inv.hookId, commands });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      const isTimeout =
        (err as { code?: string })?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ||
        /Script execution timed out/i.test(errorMsg);
      results.push({
        hookId: inv.hookId,
        commands,
        error: errorMsg,
        ...(isTimeout ? { timedOut: true } : {}),
      });
    } finally {
      pendingCall = null;
    }
  }

  const response: HookBatchResponse = {
    reqId: msg.reqId,
    totalDurationMs: performance.now() - start,
    results,
  };
  port.postMessage({ type: "HOOK_RESULT", response });
});
