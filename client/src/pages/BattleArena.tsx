import { useEffect, useRef, useState } from "react";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type BattleInputPayload,
  type MatchPausedPayload,
  type MatchStartPayload,
  type RenderState,
  type SkillSlot,
} from "@arena/shared";
import { CanvasRenderer } from "../render/CanvasRenderer";
import { getFighterAvatarUrl, getFighterInitials } from "../render/avatarMap";

interface BattleArenaProps {
  matchStart: MatchStartPayload;
  renderState: RenderState | null;
  pausedInfo: MatchPausedPayload | null;
  pingMs: number;
  onSendInput: (input: BattleInputPayload) => void;
  onToggleDummy: (moving: boolean) => void;
  onExitPractice: () => void;
}

export default function BattleArena({
  matchStart,
  renderState,
  pausedInfo,
  pingMs,
  onSendInput,
  onToggleDummy,
  onExitPractice,
}: BattleArenaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CanvasRenderer>(new CanvasRenderer());
  const keysRef = useRef<Set<string>>(new Set());
  const facingRef = useRef<1 | -1>(matchStart.mySlot === "coder2" ? -1 : 1);
  const selfPosRef = useRef<{ x: number; y: number }>({
    x: matchStart.mySlot === "coder2" ? 820 : 380,
    y: 526,
  });
  const pendingCastRef = useRef<SkillSlot | null>(null);
  const pendingJumpRef = useRef<boolean>(false);
  const pendingBasicRef = useRef<boolean>(false);
  const seqRef = useRef(0);
  const [dummyMoving, setDummyMoving] = useState(Boolean(matchStart.dummyMoving));

  const isSpectator = matchStart.mySlot === "SPECTATOR";
  const isPractice = matchStart.mode === "PRACTICE";
  const mySlot = matchStart.mySlot;

  useEffect(() => {
    rendererRef.current.clear();
  }, [matchStart.matchId]);

  useEffect(() => {
    if (renderState) {
      rendererRef.current.pushState(renderState);
      if (mySlot === "coder1" || mySlot === "coder2") {
        const me = renderState.fighters[mySlot];
        selfPosRef.current = { x: me.x, y: me.y - 29 };
        facingRef.current = me.facing;
      }
    }
  }, [renderState, mySlot]);

  // 60 FPS Canvas render loop
  useEffect(() => {
    let rafId = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          rendererRef.current.render(ctx, mySlot, now);
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mySlot]);

  // Keyboard & input streaming (60Hz)
  useEffect(() => {
    if (isSpectator) return;

    const emitInput = () => {
      const keys = keysRef.current;
      const moveX: -1 | 0 | 1 =
        ((keys.has("ArrowRight") ? 1 : 0) -
          (keys.has("ArrowLeft") ? 1 : 0)) as -1 | 0 | 1;
      const moveY: -1 | 0 | 1 =
        ((keys.has("ArrowDown") ? 1 : 0) -
          (keys.has("ArrowUp") ? 1 : 0)) as -1 | 0 | 1;
      if (moveX === 1) facingRef.current = 1;
      else if (moveX === -1) facingRef.current = -1;

      const castSlot = pendingCastRef.current;
      pendingCastRef.current = null;
      const jump = pendingJumpRef.current;
      pendingJumpRef.current = false;
      const basicAttack =
        pendingBasicRef.current ||
        keys.has("KeyA") ||
        keys.has("KeyJ") ||
        keys.has("KeyX");
      pendingBasicRef.current = false;
      seqRef.current += 1;

      // Pure keyboard aiming: cast straight along character facing direction (zero mouse dependency)
      const aimX = Math.max(0, Math.min(ARENA_WIDTH, selfPosRef.current.x + facingRef.current * 240));
      const aimY = Math.max(0, Math.min(ARENA_HEIGHT, selfPosRef.current.y));

      onSendInput({
        seq: seqRef.current,
        moveX,
        moveY,
        aimX,
        aimY,
        castSlot,
        jump,
        basicAttack,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
      }
      keysRef.current.add(e.code);
      const lowKey = e.key.toLowerCase();
      // Support Vietnamese Telex IME (e.g. "w" -> "ư") so W always fires on a single tap!
      if (!e.repeat) {
        let shouldFlush = false;
        if (e.code === "KeyQ" || lowKey === "q") {
          pendingCastRef.current = 0;
          shouldFlush = true;
        }
        if (e.code === "KeyW" || lowKey === "w" || lowKey === "ư") {
          pendingCastRef.current = 1;
          shouldFlush = true;
        }
        if (e.code === "KeyE" || lowKey === "e" || lowKey === "ê") {
          pendingCastRef.current = 2;
          shouldFlush = true;
        }
        if (e.code === "KeyR" || lowKey === "r") {
          pendingCastRef.current = 3;
          shouldFlush = true;
        }
        if (e.code === "KeyA" || e.code === "KeyJ" || e.code === "KeyX" || lowKey === "a" || lowKey === "â") {
          pendingBasicRef.current = true;
          shouldFlush = true;
        }
        if (e.code === "Space" || e.code === "ArrowUp") {
          pendingJumpRef.current = true;
          shouldFlush = true;
        }
        // Flush immediately on keypress instead of waiting for next 16ms tick
        if (shouldFlush) emitInput();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const interval = setInterval(emitInput, Math.round(1000 / 60));

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      clearInterval(interval);
    };
  }, [isSpectator, onSendInput]);

  const c1 = renderState?.fighters.coder1;
  const c2 = renderState?.fighters.coder2;
  const selfF =
    mySlot === "coder1" ? c1 : mySlot === "coder2" ? c2 : null;
  const timeSec = Math.ceil(renderState?.timeRemaining ?? 180);
  const mm = Math.floor(timeSec / 60);
  const ss = String(timeSec % 60).padStart(2, "0");

  return (
    <div className="battle-shell">
      {/* Top HUD */}
      <div className="battle-hud-top">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {(() => {
            const name = c1?.name ?? matchStart.fighters.coder1.name;
            const url = c1?.isDummy ? null : getFighterAvatarUrl(name);
            return url ? (
              <img src={url} alt={name} className="hud-avatar" style={{ borderColor: c1?.color ?? "var(--c1)" }} />
            ) : (
              <div className="hud-avatar-fallback" style={{ borderColor: c1?.color ?? "var(--c1)", background: c1?.color ?? "var(--c1)" }}>
                {getFighterInitials(name)}
              </div>
            );
          })()}
          <div style={{ flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, marginBottom: 3 }}>
            <span style={{ color: c1?.color ?? "var(--c1)" }}>{c1?.name ?? matchStart.fighters.coder1.name}</span>
            <span className="mono">{c1 ? `${Math.ceil(c1.hp)}/${c1.maxHp}${c1.shield > 0 ? ` +${Math.ceil(c1.shield)}` : ""}` : ""}</span>
          </div>
          <div className="bar-wrap">
            <div
              className="bar-fill-hp"
              style={{
                width: `${c1 ? (c1.hp / c1.maxHp) * 100 : 100}%`,
                background: c1?.color ?? "var(--c1)",
              }}
            />
            {c1 && c1.shield > 0 && (
              <div
                className="bar-fill-shield"
                style={{
                  left: 0,
                  width: `${Math.min(100, (c1.shield / c1.maxHp) * 100)}%`,
                }}
              />
            )}
            <div className="bar-text mono">{c1 ? `${Math.ceil((c1.hp / c1.maxHp) * 100)}%` : ""}</div>
          </div>
          <div className="mana-bar">
            <div
              className="mana-fill"
              style={{ width: `${c1 ? (c1.mana / c1.maxMana) * 100 : 100}%` }}
            />
          </div>
          </div>
        </div>

        <div className="timer-box">
          <div className="timer-val mono" style={{ color: renderState?.suddenDeathActive ? "#f87171" : "#f8fafc" }}>
            {isPractice ? "PRACTICE" : `${mm}:${ss}`}
          </div>
          <div style={{ fontSize: 10, color: "var(--muted)" }} className="mono">
            {isSpectator ? "KHÁN GIẢ • " : ""}
            PING {pingMs}ms
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, marginBottom: 3 }}>
            <span className="mono">{c2 ? `${Math.ceil(c2.hp)}/${c2.maxHp}${c2.shield > 0 ? ` +${Math.ceil(c2.shield)}` : ""}` : ""}</span>
            <span style={{ color: c2?.color ?? "var(--c2)" }}>{c2?.name ?? matchStart.fighters.coder2.name}</span>
          </div>
          <div className="bar-wrap">
            <div
              className="bar-fill-hp"
              style={{
                width: `${c2 ? (c2.hp / c2.maxHp) * 100 : 100}%`,
                background: c2?.color ?? "var(--c2)",
                marginLeft: "auto",
              }}
            />
            {c2 && c2.shield > 0 && (
              <div
                className="bar-fill-shield"
                style={{
                  right: 0,
                  width: `${Math.min(100, (c2.shield / c2.maxHp) * 100)}%`,
                }}
              />
            )}
            <div className="bar-text mono">{c2 ? `${Math.ceil((c2.hp / c2.maxHp) * 100)}%` : ""}</div>
          </div>
          <div className="mana-bar">
            <div
              className="mana-fill"
              style={{
                width: `${c2 ? (c2.mana / c2.maxMana) * 100 : 100}%`,
                marginLeft: "auto",
              }}
            />
          </div>
          </div>
          {(() => {
            const name = c2?.name ?? matchStart.fighters.coder2.name;
            const url = c2?.isDummy ? null : getFighterAvatarUrl(name);
            return url ? (
              <img src={url} alt={name} className="hud-avatar" style={{ borderColor: c2?.color ?? "var(--c2)" }} />
            ) : (
              <div className="hud-avatar-fallback" style={{ borderColor: c2?.color ?? "var(--c2)", background: c2?.isDummy ? "#334155" : c2?.color ?? "var(--c2)" }}>
                {c2?.isDummy ? "DM" : getFighterInitials(name)}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Canvas stage */}
      <div className="canvas-stage">
        <canvas
          ref={canvasRef}
          width={ARENA_WIDTH}
          height={ARENA_HEIGHT}
          className="arena-canvas"
          onContextMenu={(e) => e.preventDefault()}
        />

        {renderState?.cpuWarning && (
          <div className="cpu-banner">{renderState.cpuWarning.message}</div>
        )}

        {pausedInfo && (
          <div className="overlay" style={{ position: "absolute", borderRadius: 10 }}>
            <div className="card" style={{ textAlign: "center", maxWidth: 380, padding: 24 }}>
              <h3 style={{ margin: "0 0 8px", color: "var(--amber)" }}>Tạm dừng trận đấu</h3>
              <p style={{ margin: 0, fontSize: 14, color: "var(--text)" }}>
                <strong>{pausedInfo.disconnectedUser.toUpperCase()}</strong> bị mất kết nối.
              </p>
              <div className="mono" style={{ fontSize: 32, fontWeight: 800, marginTop: 10 }}>
                {pausedInfo.waitSeconds}s
              </div>
              <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>
                Chờ kết nối lại trước khi xử thua kỹ thuật...
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Bottom HUD */}
      <div className="battle-hud-bottom">
        {matchStart.selfMeta && selfF ? (
          <>
            {matchStart.selfMeta.skills.map((sk) => {
              const cd = selfF.cooldowns[sk.slot];
              const noMana = selfF.mana < sk.mana;
              return (
                <div
                  key={sk.slot}
                  className={`hud-skill ${cd > 0 ? "on-cd" : ""} ${noMana ? "no-mana" : ""}`}
                  style={{ borderTop: `3px solid ${sk.color}` }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
                    <span className="mono" style={{ fontWeight: 700, color: sk.color }}>
                      {sk.hotkey}
                    </span>
                    <span className="mono" style={{ color: noMana ? "#f87171" : "#38bdf8" }}>
                      {sk.mana} MP
                    </span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{sk.name}</div>
                  {cd > 0 && <div className="hud-skill-cd mono">{cd.toFixed(1)}s</div>}
                </div>
              );
            })}
            <div
              className="hud-skill"
              style={{
                borderTop: `3px solid ${selfF.passiveCooldown <= 0 ? "#fbbf24" : "#475569"}`,
                minWidth: 135,
              }}
            >
              <div style={{ fontSize: 10, color: "var(--amber)", fontWeight: 700 }}>
                NỘI TẠI • {matchStart.selfMeta.passive.trigger}
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
                {matchStart.selfMeta.passive.name}
              </div>
              <div className="mono" style={{ fontSize: 11, color: selfF.passiveCooldown <= 0 ? "var(--green)" : "var(--muted)" }}>
                {selfF.passiveCooldown <= 0 ? "SẴN SÀNG" : `Hồi ${selfF.passiveCooldown.toFixed(1)}s`}
              </div>
            </div>
            <div className="hud-skill" style={{ minWidth: 165, borderTop: "3px solid #f59e0b" }}>
              <div style={{ fontSize: 10, color: "#fbbf24", fontWeight: 700 }}>
                A • ĐÁNH THƯỜNG (0 MP)
              </div>
              <div className="mono" style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}>
                ← → | ↑/Space: Nhảy
              </div>
              <div className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                ↓: Tụt bậc | QWER: Chiêu
              </div>
            </div>
          </>
        ) : (
          <div style={{ fontSize: 12, color: "var(--muted)" }}>
            Chế độ Khán giả — Quan sát toàn cảnh đấu trường
          </div>
        )}

        {isPractice && (
          <div style={{ display: "flex", gap: 8, marginLeft: 8 }}>
            <button
              className="btn btn-sm"
              onClick={() => {
                const next = !dummyMoving;
                setDummyMoving(next);
                onToggleDummy(next);
              }}
            >
              Hình nộm: {dummyMoving ? "Đang chạy" : "Đứng yên"}
            </button>
            <button className="btn btn-sm btn-danger" onClick={onExitPractice}>
              Thoát về Xưởng
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
