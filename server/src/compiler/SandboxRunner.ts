import { Worker } from "node:worker_threads";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import {
  INIT_SANDBOX_TIMEOUT_MS,
  type FighterCompiledSummary,
  type HookBatchRequest,
  type HookBatchResponse,
  type HookInvocationResult,
} from "@arena/shared";

export type SandboxInitResult =
  | { ok: true; summary: FighterCompiledSummary }
  | { ok: false; errors: string[] };

export interface BatchExecResult {
  timedOut: boolean;
  runtimeError?: string;
  totalDurationMs: number;
  results: HookInvocationResult[];
}

interface PendingReq {
  resolve: (res: BatchExecResult) => void;
  timer: NodeJS.Timeout;
  startedAt: number;
}

function resolveWorkerSpec(): { url: URL; execArgv: string[] } {
  const currentUrl = import.meta.url;
  const isTs = currentUrl.endsWith(".ts");
  const currentDir = path.dirname(fileURLToPath(currentUrl));
  const workerPath = path.join(currentDir, isTs ? "sandboxWorker.ts" : "sandboxWorker.js");
  return {
    url: pathToFileURL(workerPath),
    execArgv: isTs ? ["--import", "tsx"] : [],
  };
}

export class SandboxRunner {
  private worker: Worker | null = null;
  private ready = false;
  private disposed = false;
  private pending = new Map<number, PendingReq>();
  private initPromise: Promise<SandboxInitResult> | null = null;

  constructor(
    private readonly compiledJs: string,
    private readonly initTimeoutMs: number = INIT_SANDBOX_TIMEOUT_MS,
  ) {}

  public isReady(): boolean {
    return this.ready && !this.disposed && this.worker !== null;
  }

  public init(): Promise<SandboxInitResult> {
    if (this.disposed) {
      return Promise.resolve({ ok: false, errors: ["Sandbox đã bị hủy"] });
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<SandboxInitResult>((resolve) => {
      const { url, execArgv } = resolveWorkerSpec();
      const worker = new Worker(url, {
        workerData: {
          compiledJs: this.compiledJs,
          initTimeoutMs: this.initTimeoutMs,
        },
        execArgv,
      });
      this.worker = worker;

      let settled = false;
      const finishInit = (result: SandboxInitResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(initTimer);
        if (result.ok) {
          this.ready = true;
        }
        resolve(result);
      };

      const initTimer = setTimeout(() => {
        this.terminateWorkerSync();
        finishInit({
          ok: false,
          errors: [`Quá thời gian khởi tạo nhân vật (${this.initTimeoutMs}ms)`],
        });
      }, Math.max(this.initTimeoutMs + 1500, 2000)); // allow worker thread boot overhead

      worker.on("message", (msg: Record<string, unknown>) => {
        if (this.worker !== worker) return;
        if (msg.type === "INIT_OK") {
          finishInit({ ok: true, summary: msg.summary as FighterCompiledSummary });
          return;
        }
        if (msg.type === "INIT_ERR") {
          finishInit({
            ok: false,
            errors: Array.isArray(msg.errors) ? (msg.errors as string[]) : ["Lỗi khởi tạo Sandbox"],
          });
          return;
        }
        if (msg.type === "HOOK_RESULT") {
          const response = msg.response as HookBatchResponse;
          const entry = this.pending.get(response.reqId);
          if (!entry) return;
          this.pending.delete(response.reqId);
          clearTimeout(entry.timer);
          const firstError = response.results.find((r) => r.error)?.error;
          const anyTimedOut = response.results.some((r) => r.timedOut);
          entry.resolve({
            timedOut: anyTimedOut,
            runtimeError: firstError,
            totalDurationMs: response.totalDurationMs,
            results: response.results,
          });
        }
      });

      worker.on("error", (err) => {
        if (this.worker !== worker) return;
        if (!settled) {
          finishInit({ ok: false, errors: [err.message] });
        }
        this.failAllPending(err.message);
      });

      worker.on("exit", () => {
        if (this.worker !== worker) return;
        if (!settled) {
          finishInit({ ok: false, errors: ["Sandbox worker thoát bất ngờ"] });
        }
        this.ready = false;
        this.worker = null;
        this.failAllPending("Sandbox worker đã bị dừng");
      });
    });

    return this.initPromise;
  }

  private failAllPending(reason: string): void {
    for (const [reqId, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve({
        timedOut: true,
        runtimeError: reason,
        totalDurationMs: Date.now() - entry.startedAt,
        results: [],
      });
      this.pending.delete(reqId);
    }
  }

  public runHookBatch(req: HookBatchRequest, deadlineMs: number): Promise<BatchExecResult> {
    if (!this.isReady() || !this.worker) {
      return Promise.resolve({
        timedOut: false,
        totalDurationMs: 0,
        results: [],
      });
    }

    return new Promise<BatchExecResult>((resolve) => {
      const startedAt = Date.now();
      // Give a small IPC/jitter margin so V8's strict 5ms vm timeout triggers first when possible
      const killAfterMs = Math.max(deadlineMs + 25, 30);
      const timer = setTimeout(() => {
        if (!this.pending.has(req.reqId)) return;
        this.pending.delete(req.reqId);
        // Hard-kill runaway worker immediately
        void this.terminateWorkerSync();
        resolve({
          timedOut: true,
          runtimeError: `Vượt quá thời gian thực thi Hook (${deadlineMs}ms)`,
          totalDurationMs: Date.now() - startedAt,
          results: [],
        });
      }, killAfterMs);

      this.pending.set(req.reqId, { resolve, timer, startedAt });
      this.worker!.postMessage({
        type: "HOOK_BATCH",
        reqId: req.reqId,
        invocations: req.invocations,
      });
    });
  }

  private async terminateWorkerSync(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
    if (w) {
      try {
        await w.terminate();
      } catch {
        // ignore
      }
    }
  }

  public async respawn(): Promise<SandboxInitResult> {
    await this.terminateWorkerSync();
    if (this.disposed) {
      return { ok: false, errors: ["Sandbox đã bị hủy"] };
    }
    return this.init();
  }

  public async dispose(): Promise<void> {
    this.disposed = true;
    this.failAllPending("Sandbox disposed");
    await this.terminateWorkerSync();
  }
}
