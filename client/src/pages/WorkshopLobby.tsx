import { useEffect, useState } from "react";
import {
  SKILL_HOTKEYS,
  type FighterRosterItem,
  type LobbyStatusPayload,
  type UserSlot,
} from "@arena/shared";
import {
  listFighters,
  reloadFighters,
  selectActiveFighter,
} from "../services/api";
import { getFighterAvatarUrl, getFighterInitials } from "../render/avatarMap";

interface WorkshopLobbyProps {
  mySlot: UserSlot;
  lobbyStatus: LobbyStatusPayload;
  countdown: number | null;
  lobbyError: string | null;
  onSetReady: (ready: boolean) => void;
  onStartPractice: (dummyMoving: boolean) => void;
  onLogout: () => void;
}

export default function WorkshopLobby({
  mySlot,
  lobbyStatus,
  countdown,
  lobbyError,
  onSetReady,
  onStartPractice,
  onLogout,
}: WorkshopLobbyProps) {
  const [roster, setRoster] = useState<FighterRosterItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dummyMoving, setDummyMoving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const myState = lobbyStatus[mySlot];
  const isLocked = myState.isReady || lobbyStatus.matchInProgress;

  async function refreshRoster() {
    try {
      const list = await listFighters();
      setRoster(list.fighters);
      setActiveId(list.activeId);
    } catch (err) {
      setNotice({ kind: "err", text: `Không tải được danh sách nhân vật: ${String(err)}` });
    }
  }

  useEffect(() => {
    void refreshRoster();
  }, []);

  async function handleSelect(item: FighterRosterItem) {
    if (isLocked || item.id === activeId) return;
    if (!item.hasValidFighter) {
      setNotice({ kind: "err", text: `Nhân vật "${item.displayName}" đang lỗi biên dịch, hãy kiểm tra file code.` });
      return;
    }
    try {
      await selectActiveFighter(item.id);
      setActiveId(item.id);
      setNotice({ kind: "ok", text: `Đã chọn "${item.displayName}" xuất trận!` });
    } catch (err) {
      setNotice({
        kind: "err",
        text: (err as { error?: string })?.error ?? "Không thể chọn nhân vật",
      });
    }
  }

  async function handleReloadFromDisk() {
    if (isLocked || reloading) return;
    setReloading(true);
    setNotice(null);
    try {
      const res = await reloadFighters();
      setRoster(res.fighters);
      setActiveId(res.activeId);
      const errCount = Object.keys(res.errors ?? {}).length;
      if (errCount > 0) {
        const firstKey = Object.keys(res.errors!)[0];
        setNotice({
          kind: "err",
          text: `Đã quét lại: ${res.fighters.length} nhân vật (${errCount} file lỗi — ${firstKey}: ${res.errors![firstKey][0]})`,
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Đã tải lại ${res.fighters.length} nhân vật hợp lệ từ file code!`,
        });
      }
    } catch (err) {
      setNotice({ kind: "err", text: `Lỗi tải lại: ${String(err)}` });
    } finally {
      setReloading(false);
    }
  }

  const activeEntry = roster.find((r) => r.id === activeId) ?? roster[0] ?? null;
  const summary = activeEntry?.verifiedSummary ?? null;

  return (
    <div className="workshop-shell">
      <div className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 16 }}>ARENA BATTLE ONLINE</strong>
          <span
            className="badge"
            style={{
              background: mySlot === "coder1" ? "rgba(56,189,248,0.16)" : "rgba(251,113,133,0.16)",
              color: mySlot === "coder1" ? "var(--c1)" : "var(--c2)",
              border: `1px solid ${mySlot === "coder1" ? "var(--c1)" : "var(--c2)"}`,
            }}
          >
            {mySlot.toUpperCase()}
          </span>
          {isLocked && <span className="badge badge-warn">ĐÃ KHÓA SẴN SÀNG</span>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {countdown !== null && (
            <span className="badge badge-ready">Vào trận sau {countdown}s...</span>
          )}
          <button className="btn btn-sm" onClick={onLogout}>
            Đăng xuất
          </button>
        </div>
      </div>

      <div className="select-lobby-grid">
        {/* Cột trái: Danh sách nhân vật chọn đấu */}
        <div className="card select-roster-pane">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20 }}>Chọn nhân vật của bạn</h2>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                Đã có <strong>{roster.length}</strong> nhân vật trong kho riêng của <strong>{mySlot}</strong>.
              </div>
            </div>
            <button
              className="btn btn-sm"
              disabled={isLocked || reloading}
              onClick={() => void handleReloadFromDisk()}
            >
              {reloading ? "Đang quét..." : "↻ Tải lại từ file code"}
            </button>
          </div>

          {(notice || lobbyError) && (
            <div
              className={notice?.kind === "ok" && !lobbyError ? "ok-box" : "error-box"}
              style={{ marginTop: 12, marginBottom: 0 }}
            >
              {lobbyError ?? notice?.text}
            </div>
          )}

          <div className="hero-grid">
            {roster.map((item) => {
              const isAct = item.id === activeId;
              const sum = item.verifiedSummary;
              const avatarUrl = getFighterAvatarUrl(sum?.name ?? item.displayName);
              const accent = sum?.color ?? "#64748b";
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => void handleSelect(item)}
                  className={`hero-card ${isAct ? "active" : ""}`}
                  style={{
                    borderColor: isAct ? accent : undefined,
                    boxShadow: isAct ? `0 0 0 1px ${accent}, 0 12px 28px rgba(0,0,0,0.4)` : undefined,
                  }}
                >
                  <div className="hero-portrait-wrap">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={item.displayName} className="hero-portrait" />
                    ) : (
                      <div className="hero-portrait-fallback" style={{ background: accent }}>
                        {getFighterInitials(sum?.name ?? item.displayName)}
                      </div>
                    )}
                    {isAct && (
                      <span className="hero-active-tag">ĐANG CHỌN</span>
                    )}
                    {!item.hasValidFighter && (
                      <span className="hero-error-tag">LỖI CODE</span>
                    )}
                  </div>
                  <div style={{ padding: "10px 12px", textAlign: "left" }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: isAct ? accent : "var(--text)" }}>
                      {sum?.name ?? item.displayName}
                    </div>
                    {sum ? (
                      <div className="mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <span>HP {sum.derivedStats.maxHp}</span>
                        <span>SPD {sum.derivedStats.moveSpeed}</span>
                        <span>MP/s {sum.derivedStats.manaRegen}</span>
                      </div>
                    ) : (
                      <div style={{ fontSize: 11, color: "#fca5a5", marginTop: 4 }}>
                        File .ts không hợp lệ
                      </div>
                    )}
                    <div className="mono" style={{ fontSize: 10, color: "#64748b", marginTop: 4 }}>
                      {item.id}.ts
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="hint-strip mono">
            Thêm nhân vật mới: tạo file <strong>.ts</strong> trong{" "}
            <strong>server/storage/fighters/{mySlot}/</strong> rồi bấm{" "}
            <strong>"↻ Tải lại từ file code"</strong>.
          </div>
        </div>

        {/* Cột phải: Chi tiết chiêu thức & Ghép trận */}
        <div className="sidebar-pane">
          <div className="card">
            {summary ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {(() => {
                    const url = getFighterAvatarUrl(summary.name);
                    return url ? (
                      <img src={url} alt={summary.name} className="hud-avatar" style={{ width: 56, height: 56, borderColor: summary.color }} />
                    ) : (
                      <div className="hud-avatar-fallback" style={{ width: 56, height: 56, borderColor: summary.color, background: summary.color }}>
                        {getFighterInitials(summary.name)}
                      </div>
                    );
                  })()}
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 800, color: summary.color }}>
                      {summary.name}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      Điều khiển: ← → • ↑/Space: Nhảy • ↓: Tụt bậc • QWER
                    </div>
                  </div>
                </div>

                <div className="stat-grid mono" style={{ marginTop: 12 }}>
                  <div className="stat-chip">
                    <div className="label">HP</div>
                    <div className="val">{summary.derivedStats.maxHp}</div>
                  </div>
                  <div className="stat-chip">
                    <div className="label">Speed</div>
                    <div className="val">{summary.derivedStats.moveSpeed}</div>
                  </div>
                  <div className="stat-chip">
                    <div className="label">Mana/s</div>
                    <div className="val">{summary.derivedStats.manaRegen}</div>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  {summary.skills.map((s, idx) => (
                    <div className="skill-card" key={idx} style={{ borderLeftColor: s.color }}>
                      <div className="skill-card-head">
                        <span>
                          [{SKILL_HOTKEYS[idx]}] {s.name}
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                          {s.type}
                        </span>
                      </div>
                      <div className="skill-card-meta mono">
                        <span>Mana {s.cost.mana}</span>
                        <span>CD {s.cost.cooldown}s</span>
                        <span>Cast {s.cost.castTime}s</span>
                        <span>Pwr {s.cost.powerScore}</span>
                      </div>
                    </div>
                  ))}
                  <div className="skill-card" style={{ borderLeftColor: "var(--amber)" }}>
                    <div className="skill-card-head">
                      <span>[Nội tại] {summary.passive.name}</span>
                      <span className="mono" style={{ fontSize: 10, color: "var(--amber)" }}>
                        {summary.passive.trigger}
                      </span>
                    </div>
                    <div className="skill-card-meta mono">
                      <span>CD {summary.passive.cooldown}s</span>
                      <span>{summary.passive.action.type}</span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, color: "var(--muted)" }}>
                Chưa chọn nhân vật hợp lệ nào.
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>Đấu thử với Hình nộm</strong>
              <label style={{ fontSize: 11, color: "var(--muted)", display: "flex", alignItems: "center", gap: 4 }}>
                <input
                  type="checkbox"
                  checked={dummyMoving}
                  onChange={(e) => setDummyMoving(e.target.checked)}
                />
                Di chuyển
              </label>
            </div>
            <button
              className="btn"
              style={{ width: "100%" }}
              disabled={isLocked || !myState.hasValidFighter}
              onClick={() => onStartPractice(dummyMoving)}
            >
              Mở phòng tập ({summary?.name ?? "—"})
            </button>
          </div>

          <div className="card">
            <strong style={{ fontSize: 13 }}>Trạng thái Phòng chờ</strong>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{mySlot === "coder1" ? "Coder 1 (Bạn)" : "Coder 1"}</span>
                <span className={`badge ${lobbyStatus.coder1.online ? "badge-online" : "badge-offline"}`}>
                  {lobbyStatus.coder1.online
                    ? lobbyStatus.coder1.isReady
                      ? "ĐÃ SẴN SÀNG"
                      : "ĐANG CHỌN TƯỚNG"
                    : "OFFLINE"}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{mySlot === "coder2" ? "Coder 2 (Bạn)" : "Coder 2"}</span>
                <span className={`badge ${lobbyStatus.coder2.online ? "badge-online" : "badge-offline"}`}>
                  {lobbyStatus.coder2.online
                    ? lobbyStatus.coder2.isReady
                      ? "ĐÃ SẴN SÀNG"
                      : "ĐANG CHỌN TƯỚNG"
                    : "OFFLINE"}
                </span>
              </div>
            </div>

            <button
              className={`btn ${myState.isReady ? "btn-danger" : "btn-success"}`}
              style={{ width: "100%", marginTop: 12, padding: "12px 14px", fontSize: 14 }}
              disabled={(!myState.hasValidFighter && !myState.isReady) || lobbyStatus.matchInProgress}
              onClick={() => onSetReady(!myState.isReady)}
            >
              {myState.isReady ? "Hủy sẵn sàng" : "Sẵn sàng chiến đấu!"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
