import crypto from "node:crypto";
import type { Server as SocketIOServer, Socket } from "socket.io";
import {
  COUNTDOWN_SEC,
  DISCONNECT_PAUSE_SEC,
  SKILL_HOTKEYS,
  type BattleInputPayload,
  type FighterCompiledSummary,
  type LobbyStatusPayload,
  type MatchEndPayload,
  type MatchStartPayload,
  type SelfFighterMeta,
  type SkillSlot,
  type UserSlot,
  type ViewerRole,
} from "@arena/shared";
import { verifyFighterToken } from "../auth/authMiddleware.js";
import { SandboxRunner } from "../compiler/SandboxRunner.js";
import { GameRoom } from "../engine/GameRoom.js";

export interface CompiledFighterEntry {
  id: string;
  compiledJs: string;
  summary: FighterCompiledSummary;
}

export interface MatchManagerOptions {
  io: SocketIOServer;
  jwtSecret: string;
  getActiveCompiled: (slot: UserSlot) => CompiledFighterEntry | null;
  countdownSec?: number;
  disconnectPauseSec?: number;
}

interface SocketMeta {
  role: ViewerRole;
  slot?: UserSlot;
}

export class MatchManager {
  private readonly io: SocketIOServer;
  private readonly jwtSecret: string;
  private readonly getActiveCompiled: (slot: UserSlot) => CompiledFighterEntry | null;
  private readonly countdownSec: number;
  private readonly disconnectPauseSec: number;

  private activeSockets: Partial<Record<UserSlot, Socket>> = {};
  private readyState: Record<UserSlot, boolean> = { coder1: false, coder2: false };
  private rematchState: Record<UserSlot, boolean> = { coder1: false, coder2: false };
  private countdownTimer: NodeJS.Timeout | null = null;
  private countdownLeft = 0;

  private pvpRoom: GameRoom | null = null;
  private lastMatchEnd: MatchEndPayload | null = null;
  private practiceRooms: Partial<Record<UserSlot, GameRoom>> = {};

  private disconnectTimers: Partial<Record<UserSlot, NodeJS.Timeout>> = {};
  private disconnectRemaining: Partial<Record<UserSlot, number>> = {};

  constructor(opts: MatchManagerOptions) {
    this.io = opts.io;
    this.jwtSecret = opts.jwtSecret;
    this.getActiveCompiled = opts.getActiveCompiled;
    this.countdownSec = opts.countdownSec ?? COUNTDOWN_SEC;
    this.disconnectPauseSec = opts.disconnectPauseSec ?? DISCONNECT_PAUSE_SEC;

    this.attachMiddlewareAndHandlers();
  }

  public isLockedForEdit(slot: UserSlot): boolean {
    return this.readyState[slot] || this.pvpRoom !== null;
  }

  public isInActivePvp(): boolean {
    return this.pvpRoom !== null;
  }

  public notifyFighterUpdated(slot: UserSlot): void {
    const compiled = this.getActiveCompiled(slot);
    if (!compiled && this.readyState[slot]) {
      this.readyState[slot] = false;
      this.cancelCountdown();
    }
    this.broadcastLobbyStatus();
  }

  private buildLobbyStatus(): LobbyStatusPayload {
    return {
      coder1: {
        online: Boolean(this.activeSockets.coder1?.connected),
        hasValidFighter: this.getActiveCompiled("coder1") !== null,
        isReady: this.readyState.coder1,
      },
      coder2: {
        online: Boolean(this.activeSockets.coder2?.connected),
        hasValidFighter: this.getActiveCompiled("coder2") !== null,
        isReady: this.readyState.coder2,
      },
      matchInProgress: this.pvpRoom !== null,
    };
  }

  private broadcastLobbyStatus(): void {
    this.io.emit("lobby:status", this.buildLobbyStatus());
  }

  private buildSelfMeta(slot: UserSlot, summary: FighterCompiledSummary): SelfFighterMeta {
    return {
      slot,
      name: summary.name,
      color: summary.color,
      skills: summary.skills.map((s, idx) => ({
        slot: idx as SkillSlot,
        hotkey: SKILL_HOTKEYS[idx],
        name: s.name,
        type: s.type,
        color: s.color,
        mana: s.cost.mana,
        cooldown: s.cost.cooldown,
        castTime: s.cost.castTime,
      })),
      passive: {
        name: summary.passive.name,
        trigger: summary.passive.trigger,
        cooldown: summary.passive.cooldown,
      },
    };
  }

  private buildStartPayload(
    room: GameRoom,
    viewer: UserSlot | "SPECTATOR",
    summaries: Record<UserSlot, FighterCompiledSummary>,
    dummyMoving?: boolean,
  ): MatchStartPayload {
    return {
      matchId: room.matchId,
      mode: room.mode,
      mySlot: viewer,
      selfMeta: viewer === "SPECTATOR" ? null : this.buildSelfMeta(viewer, summaries[viewer]),
      fighters: {
        coder1: {
          slot: "coder1",
          name: summaries.coder1.name,
          color: summaries.coder1.color,
        },
        coder2: {
          slot: "coder2",
          name: room.mode === "PRACTICE" ? "Hình nộm (Dummy)" : summaries.coder2.name,
          color: room.mode === "PRACTICE" ? "#94a3b8" : summaries.coder2.color,
        },
      },
      dummyMoving,
    };
  }

  private attachMiddlewareAndHandlers(): void {
    this.io.use((socket, next) => {
      const auth = socket.handshake.auth as { token?: string; spectator?: boolean } | undefined;
      if (auth?.spectator === true) {
        (socket.data as SocketMeta) = { role: "SPECTATOR" };
        return next();
      }
      if (typeof auth?.token !== "string") {
        return next(new Error("Thiếu thông tin xác thực"));
      }
      const verified = verifyFighterToken(auth.token, this.jwtSecret);
      if (!verified) {
        return next(new Error("Token không hợp lệ"));
      }
      const slot = verified.userId;
      const existing = this.activeSockets[slot];
      // During active PvP, reject duplicate connection if old socket is still connected
      if (this.pvpRoom !== null && existing && existing.connected) {
        return next(new Error("Tài khoản đang trong trận đấu trên một phiên kết nối khác"));
      }
      (socket.data as SocketMeta) = { role: "FIGHTER", slot };
      return next();
    });

    this.io.on("connection", (socket) => {
      const meta = socket.data as SocketMeta;

      socket.on("ping:check", (ts: number, cb?: (echo: number) => void) => {
        if (typeof cb === "function") cb(ts);
      });

      if (meta.role === "SPECTATOR") {
        socket.join("spectators");
        socket.emit("lobby:status", this.buildLobbyStatus());
        if (this.pvpRoom && this.lastPvpSummaries) {
          socket.emit("match:start", this.buildStartPayload(this.pvpRoom, "SPECTATOR", this.lastPvpSummaries));
          socket.emit("match:state", this.pvpRoom.getRenderState());
          if (this.getPrimaryDisconnected()) {
            const dSlot = this.getPrimaryDisconnected()!;
            socket.emit("match:paused", {
              disconnectedUser: dSlot,
              waitSeconds: this.disconnectRemaining[dSlot] ?? this.disconnectPauseSec,
            });
          }
        }
        return;
      }

      const slot = meta.slot!;
      const oldSocket = this.activeSockets[slot];
      if (oldSocket && oldSocket.id !== socket.id && oldSocket.connected) {
        oldSocket.emit("session:kicked", {
          reason: "Tài khoản đã đăng nhập ở một thiết bị/tab khác",
        });
        oldSocket.disconnect(true);
      }

      this.activeSockets[slot] = socket;
      socket.emit("lobby:status", this.buildLobbyStatus());
      this.broadcastLobbyStatus();

      // Check reconnect to paused PvP match
      if (this.pvpRoom && this.lastPvpSummaries) {
        if (this.disconnectRemaining[slot] !== undefined) {
          this.clearDisconnectPause(slot);
        }
        socket.emit("match:start", this.buildStartPayload(this.pvpRoom, slot, this.lastPvpSummaries));
        socket.emit("match:state", this.pvpRoom.getRenderState());
      }

      socket.on("lobby:setReady", (payload: { ready?: boolean }) => {
        if (this.pvpRoom) return;
        const wantReady = Boolean(payload?.ready);
        if (wantReady && !this.getActiveCompiled(slot)) {
          socket.emit("lobby:error", { message: "Hãy kiểm tra & lưu nhân vật hợp lệ trước khi Sẵn sàng" });
          return;
        }
        // If already both ready and countdown started, ignore unready only? Spec allows cancel if opponent not ready
        if (!wantReady && this.readyState.coder1 && this.readyState.coder2 && this.countdownTimer) {
          this.cancelCountdown();
        }
        this.readyState[slot] = wantReady;
        this.broadcastLobbyStatus();
        if (this.readyState.coder1 && this.readyState.coder2) {
          this.startCountdown();
        } else {
          this.cancelCountdown();
        }
      });

      socket.on("practice:start", async (payload: { dummyMoving?: boolean }) => {
        if (this.pvpRoom || this.readyState[slot]) return;
        const entry = this.getActiveCompiled(slot);
        if (!entry) {
          socket.emit("lobby:error", { message: "Hãy kiểm tra & lưu nhân vật trước khi Đấu thử" });
          return;
        }
        await this.stopPractice(slot);
        const runner = new SandboxRunner(entry.compiledJs);
        const init = await runner.init();
        if (!init.ok) {
          await runner.dispose();
          socket.emit("lobby:error", { message: init.errors.join("; ") });
          return;
        }
        // Re-verify after async worker init so a stale Practice room cannot hijack PvP inputs
        if (this.pvpRoom || this.readyState[slot] || !this.activeSockets[slot]?.connected) {
          await runner.dispose();
          return;
        }
        const matchId = `prac_${slot}_${crypto.randomBytes(3).toString("hex")}`;
        const dummyMoving = Boolean(payload?.dummyMoving);
        const summaries: Record<UserSlot, FighterCompiledSummary> = {
          coder1: entry.summary,
          coder2: entry.summary,
        };
        const room = new GameRoom({
          matchId,
          mode: "PRACTICE",
          fighters: summaries,
          runners: { coder1: runner },
          dummyMoving,
          onState: (state) => {
            if (this.activeSockets[slot]?.connected) {
              this.activeSockets[slot]!.emit("match:state", state);
            }
          },
          onEnd: () => {},
        });
        this.practiceRooms[slot] = room;
        socket.emit("match:start", this.buildStartPayload(room, "coder1", summaries, dummyMoving));
        socket.emit("match:state", room.getRenderState());
        room.startLoop();
      });

      socket.on("practice:toggleDummy", (payload: { dummyMoving?: boolean }) => {
        const room = this.practiceRooms[slot];
        if (room) {
          room.setDummyMoving(Boolean(payload?.dummyMoving));
        }
      });

      socket.on("practice:stop", () => {
        void this.stopPractice(slot);
      });

      socket.on("battle:input", (input: Partial<BattleInputPayload>) => {
        const prac = this.practiceRooms[slot];
        if (prac) {
          // Player controls coder1 slot inside their own Practice room
          prac.setInput("coder1", input);
          return;
        }
        if (this.pvpRoom && !this.pvpRoom.isPaused()) {
          this.pvpRoom.setInput(slot, input);
        }
      });

      socket.on("battle:rematch", (payload: { accept?: boolean }) => {
        if (!this.lastMatchEnd || this.pvpRoom) return;
        this.rematchState[slot] = Boolean(payload?.accept);
        this.lastMatchEnd.rematchReady = { ...this.rematchState };
        this.emitToPvpParticipants("match:end", this.lastMatchEnd);
        if (this.rematchState.coder1 && this.rematchState.coder2) {
          this.lastMatchEnd = null;
          this.rematchState = { coder1: false, coder2: false };
          this.readyState = { coder1: true, coder2: true };
          this.broadcastLobbyStatus();
          this.startCountdown();
        }
      });

      socket.on("battle:leaveResult", () => {
        this.rematchState[slot] = false;
        this.readyState[slot] = false;
        if (this.lastMatchEnd) {
          this.lastMatchEnd.rematchReady[slot] = false;
        }
        this.cancelCountdown();
        this.broadcastLobbyStatus();
      });

      socket.on("disconnect", () => {
        if (this.activeSockets[slot]?.id !== socket.id) return;
        delete this.activeSockets[slot];
        void this.stopPractice(slot);

        if (this.pvpRoom && !this.pvpRoom.isEnded()) {
          this.handlePvpDisconnect(slot);
        } else {
          this.readyState[slot] = false;
          this.cancelCountdown();
          this.broadcastLobbyStatus();
        }
      });
    });
  }

  private lastPvpSummaries: Record<UserSlot, FighterCompiledSummary> | null = null;

  private emitToPvpParticipants(event: string, payload: unknown): void {
    this.activeSockets.coder1?.emit(event, payload);
    this.activeSockets.coder2?.emit(event, payload);
    this.io.to("spectators").emit(event, payload);
  }

  private async stopPractice(slot: UserSlot): Promise<void> {
    const room = this.practiceRooms[slot];
    if (!room) return;
    delete this.practiceRooms[slot];
    await room.dispose();
  }

  private startCountdown(): void {
    if (this.countdownTimer || this.pvpRoom) return;
    this.countdownLeft = this.countdownSec;
    this.emitToPvpParticipants("match:countdown", { seconds: this.countdownLeft });

    this.countdownTimer = setInterval(() => {
      this.countdownLeft -= 1;
      if (this.countdownLeft > 0) {
        this.emitToPvpParticipants("match:countdown", { seconds: this.countdownLeft });
      } else {
        this.cancelCountdown();
        void this.launchPvpMatch();
      }
    }, 1000);
  }

  private cancelCountdown(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
      this.emitToPvpParticipants("match:countdown", { seconds: 0 });
    }
  }

  private async launchPvpMatch(): Promise<void> {
    if (this.pvpRoom) return;
    const c1 = this.getActiveCompiled("coder1");
    const c2 = this.getActiveCompiled("coder2");
    if (!c1 || !c2) {
      this.readyState = { coder1: Boolean(c1), coder2: Boolean(c2) };
      this.broadcastLobbyStatus();
      return;
    }

    await this.stopPractice("coder1");
    await this.stopPractice("coder2");

    const r1 = new SandboxRunner(c1.compiledJs);
    const r2 = new SandboxRunner(c2.compiledJs);
    const [init1, init2] = await Promise.all([r1.init(), r2.init()]);
    if (!init1.ok || !init2.ok) {
      await Promise.all([r1.dispose(), r2.dispose()]);
      this.readyState = { coder1: init1.ok, coder2: init2.ok };
      this.broadcastLobbyStatus();
      return;
    }

    const matchId = `pvp_${crypto.randomBytes(4).toString("hex")}`;
    const summaries: Record<UserSlot, FighterCompiledSummary> = {
      coder1: c1.summary,
      coder2: c2.summary,
    };
    this.lastPvpSummaries = summaries;
    this.lastMatchEnd = null;
    this.rematchState = { coder1: false, coder2: false };

    const room = new GameRoom({
      matchId,
      mode: "PVP",
      fighters: summaries,
      runners: { coder1: r1, coder2: r2 },
      onState: (state) => {
        this.emitToPvpParticipants("match:state", state);
      },
      onEnd: (endPayload) => {
        this.clearAllDisconnectTimers();
        this.lastMatchEnd = endPayload;
        this.readyState = { coder1: false, coder2: false };
        this.emitToPvpParticipants("match:end", endPayload);
        const endedRoom = this.pvpRoom;
        this.pvpRoom = null;
        this.lastPvpSummaries = null;
        this.broadcastLobbyStatus();
        if (endedRoom) {
          void endedRoom.dispose();
        }
      },
    });

    this.pvpRoom = room;
    this.broadcastLobbyStatus();

    this.activeSockets.coder1?.emit("match:start", this.buildStartPayload(room, "coder1", summaries));
    this.activeSockets.coder2?.emit("match:start", this.buildStartPayload(room, "coder2", summaries));
    this.io.to("spectators").emit("match:start", this.buildStartPayload(room, "SPECTATOR", summaries));
    this.emitToPvpParticipants("match:state", room.getRenderState());
    room.startLoop();
  }

  private getPrimaryDisconnected(): UserSlot | null {
    if (this.disconnectRemaining.coder1 !== undefined) return "coder1";
    if (this.disconnectRemaining.coder2 !== undefined) return "coder2";
    return null;
  }

  private handlePvpDisconnect(slot: UserSlot): void {
    if (!this.pvpRoom) return;
    this.pvpRoom.pause();
    this.disconnectRemaining[slot] = this.disconnectPauseSec;
    this.emitToPvpParticipants("match:paused", {
      disconnectedUser: slot,
      waitSeconds: this.disconnectRemaining[slot]!,
    });

    if (this.disconnectTimers[slot]) clearInterval(this.disconnectTimers[slot]!);
    this.disconnectTimers[slot] = setInterval(() => {
      const left = (this.disconnectRemaining[slot] ?? 1) - 1;
      this.disconnectRemaining[slot] = left;
      if (left <= 0) {
        const winner: UserSlot = slot === "coder1" ? "coder2" : "coder1";
        this.clearAllDisconnectTimers();
        this.pvpRoom?.forceEnd(winner, "DISCONNECT");
      } else {
        this.emitToPvpParticipants("match:paused", {
          disconnectedUser: slot,
          waitSeconds: left,
        });
      }
    }, 1000);
  }

  private clearDisconnectPause(slot: UserSlot): void {
    if (this.disconnectTimers[slot]) {
      clearInterval(this.disconnectTimers[slot]!);
      delete this.disconnectTimers[slot];
    }
    delete this.disconnectRemaining[slot];
    if (!this.getPrimaryDisconnected()) {
      this.pvpRoom?.resume();
    }
  }

  private clearAllDisconnectTimers(): void {
    for (const s of ["coder1", "coder2"] as const) {
      if (this.disconnectTimers[s]) {
        clearInterval(this.disconnectTimers[s]!);
        delete this.disconnectTimers[s];
      }
      delete this.disconnectRemaining[s];
    }
  }

  public async dispose(): Promise<void> {
    this.cancelCountdown();
    this.clearAllDisconnectTimers();
    if (this.pvpRoom) {
      await this.pvpRoom.dispose();
      this.pvpRoom = null;
    }
    await Promise.all([this.stopPractice("coder1"), this.stopPractice("coder2")]);
  }
}
