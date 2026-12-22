import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import type {
  BattleInputPayload,
  LobbyStatusPayload,
  MatchEndPayload,
  MatchPausedPayload,
  MatchStartPayload,
  RenderState,
  UserSlot,
} from "@arena/shared";
import { clearAuth, getSavedToken, getSavedUser, saveAuth } from "./services/api";
import { connectArenaSocket } from "./services/socket";
import LoginPage from "./pages/LoginPage";
import WorkshopLobby from "./pages/WorkshopLobby";
import BattleArena from "./pages/BattleArena";
import ResultModal from "./components/ResultModal";

type SessionMode =
  | { kind: "LOGIN" }
  | { kind: "FIGHTER"; token: string; slot: UserSlot }
  | { kind: "SPECTATOR" };

const INITIAL_LOBBY: LobbyStatusPayload = {
  coder1: { online: false, hasValidFighter: false, isReady: false },
  coder2: { online: false, hasValidFighter: false, isReady: false },
  matchInProgress: false,
};

export default function App() {
  const [session, setSession] = useState<SessionMode>(() => {
    const t = getSavedToken();
    const u = getSavedUser();
    return t && u ? { kind: "FIGHTER", token: t, slot: u } : { kind: "LOGIN" };
  });

  const socketRef = useRef<Socket | null>(null);
  const [lobbyStatus, setLobbyStatus] = useState<LobbyStatusPayload>(INITIAL_LOBBY);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [matchStart, setMatchStart] = useState<MatchStartPayload | null>(null);
  const [renderState, setRenderState] = useState<RenderState | null>(null);
  const [pausedInfo, setPausedInfo] = useState<MatchPausedPayload | null>(null);
  const [matchEnd, setMatchEnd] = useState<MatchEndPayload | null>(null);
  const [pingMs, setPingMs] = useState(0);
  const [kickedMsg, setKickedMsg] = useState<string | null>(null);

  const resetMatchView = useCallback(() => {
    setMatchStart(null);
    setRenderState(null);
    setMatchEnd(null);
    setPausedInfo(null);
    setCountdown(null);
    setLobbyError(null);
  }, []);

  useEffect(() => {
    if (session.kind === "LOGIN") {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return;
    }

    const sock = connectArenaSocket(
      session.kind === "SPECTATOR"
        ? { spectator: true }
        : { token: session.token },
    );
    socketRef.current = sock;

    sock.on("lobby:status", (payload: LobbyStatusPayload) => {
      setLobbyStatus(payload);
    });
    sock.on("lobby:error", (payload: { message: string }) => {
      setLobbyError(payload.message);
    });
    sock.on("session:kicked", (payload: { reason: string }) => {
      setKickedMsg(payload.reason);
      clearAuth();
      resetMatchView();
      setSession({ kind: "LOGIN" });
    });
    sock.on("connect_error", (err) => {
      if (/Token không hợp lệ|Thiếu thông tin/.test(err.message)) {
        clearAuth();
        resetMatchView();
        setSession({ kind: "LOGIN" });
      } else {
        setLobbyError(err.message);
      }
    });
    sock.on("match:countdown", (payload: { seconds: number }) => {
      setCountdown(payload.seconds > 0 ? payload.seconds : null);
      if (payload.seconds > 0) setMatchEnd(null);
    });
    sock.on("match:start", (payload: MatchStartPayload) => {
      setCountdown(null);
      setPausedInfo(null);
      setMatchEnd(null);
      setLobbyError(null);
      setMatchStart(payload);
    });
    sock.on("match:state", (state: RenderState) => {
      setRenderState(state);
      if (!state.paused) setPausedInfo(null);
    });
    sock.on("match:paused", (payload: MatchPausedPayload) => {
      setPausedInfo(payload);
    });
    sock.on("match:end", (payload: MatchEndPayload) => {
      setPausedInfo(null);
      setMatchEnd(payload);
    });

    const pingTimer = setInterval(() => {
      if (!sock.connected) return;
      const t0 = performance.now();
      sock.emit("ping:check", t0, (echo: number) => {
        if (typeof echo === "number") {
          setPingMs(Math.round(performance.now() - echo));
        }
      });
    }, 2000);

    return () => {
      clearInterval(pingTimer);
      sock.disconnect();
      socketRef.current = null;
    };
  }, [session, resetMatchView]);

  const handleLoginFighter = useCallback((token: string, userId: UserSlot) => {
    saveAuth(token, userId);
    setKickedMsg(null);
    resetMatchView();
    setSession({ kind: "FIGHTER", token, slot: userId });
  }, [resetMatchView]);

  const handleLogout = useCallback(() => {
    clearAuth();
    resetMatchView();
    setSession({ kind: "LOGIN" });
  }, [resetMatchView]);

  const handleSendInput = useCallback((input: BattleInputPayload) => {
    socketRef.current?.emit("battle:input", input);
  }, []);

  if (session.kind === "LOGIN") {
    return (
      <>
        {kickedMsg && (
          <div className="cpu-banner" style={{ top: 18 }}>
            {kickedMsg}
          </div>
        )}
        <LoginPage
          onLoginFighter={handleLoginFighter}
          onEnterSpectator={() => setSession({ kind: "SPECTATOR" })}
        />
      </>
    );
  }

  if (matchStart) {
    return (
      <>
        <BattleArena
          matchStart={matchStart}
          renderState={renderState}
          pausedInfo={pausedInfo}
          pingMs={pingMs}
          onSendInput={handleSendInput}
          onToggleDummy={(moving) => socketRef.current?.emit("practice:toggleDummy", { dummyMoving: moving })}
          onExitPractice={() => {
            socketRef.current?.emit("practice:stop", {});
            setMatchStart(null);
            setRenderState(null);
          }}
        />
        {countdown !== null && (
          <div className="overlay">
            <div className="card" style={{ textAlign: "center", padding: "28px 42px" }}>
              <div className="badge badge-ready" style={{ marginBottom: 8 }}>
                CHUẨN BỊ ĐẤU LẠI
              </div>
              <div className="mono" style={{ fontSize: 64, fontWeight: 800, color: "var(--c1)" }}>
                {countdown}
              </div>
            </div>
          </div>
        )}
        {matchEnd && countdown === null && (
          <ResultModal
            result={matchEnd}
            mySlot={matchStart.mySlot}
            onRematch={(accept) => socketRef.current?.emit("battle:rematch", { accept })}
            onBackToWorkshop={() => {
              socketRef.current?.emit("battle:leaveResult", {});
              setMatchEnd(null);
              setMatchStart(null);
              setRenderState(null);
            }}
          />
        )}
      </>
    );
  }

  if (session.kind === "SPECTATOR") {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: "center" }}>
          <div className="badge badge-ready" style={{ marginBottom: 10 }}>
            CHẾ ĐỘ KHÁN GIẢ
          </div>
          <h2 style={{ margin: "0 0 10px" }}>Đang chờ trận đấu bắt đầu...</h2>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            Coder 1: <strong>{lobbyStatus.coder1.online ? (lobbyStatus.coder1.isReady ? "Đã Sẵn sàng" : "Đang code") : "Offline"}</strong>
            <br />
            Coder 2: <strong>{lobbyStatus.coder2.online ? (lobbyStatus.coder2.isReady ? "Đã Sẵn sàng" : "Đang code") : "Offline"}</strong>
          </p>
          {countdown !== null && (
            <div className="mono" style={{ fontSize: 42, fontWeight: 800, color: "var(--c1)", margin: "12px 0" }}>
              {countdown}
            </div>
          )}
          <button className="btn" onClick={handleLogout} style={{ marginTop: 12 }}>
            Quay lại Đăng nhập
          </button>
        </div>
      </div>
    );
  }

  return (
    <WorkshopLobby
      mySlot={session.slot}
      lobbyStatus={lobbyStatus}
      countdown={countdown}
      lobbyError={lobbyError}
      onSetReady={(ready) => {
        setLobbyError(null);
        socketRef.current?.emit("lobby:setReady", { ready });
      }}
      onStartPractice={(dummyMoving) => {
        setLobbyError(null);
        socketRef.current?.emit("practice:start", { dummyMoving });
      }}
      onLogout={handleLogout}
    />
  );
}
