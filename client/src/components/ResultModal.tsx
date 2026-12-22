import { SKILL_HOTKEYS, type MatchEndPayload, type UserSlot } from "@arena/shared";
import { getFighterAvatarUrl, getFighterInitials } from "../render/avatarMap";

interface ResultModalProps {
  result: MatchEndPayload;
  mySlot: UserSlot | "SPECTATOR";
  onRematch: (accept: boolean) => void;
  onBackToWorkshop: () => void;
}

const REASON_LABELS: Record<MatchEndPayload["reason"], string> = {
  KO: "Hạ gục (KO)",
  TIMEOUT: "Hết 180s (so % máu)",
  DISCONNECT: "Xử thua mất kết nối",
};

export default function ResultModal({
  result,
  mySlot,
  onRematch,
  onBackToWorkshop,
}: ResultModalProps) {
  const isSpectator = mySlot === "SPECTATOR";
  const myRematch = mySlot === "coder1" || mySlot === "coder2" ? result.rematchReady[mySlot] : false;

  const title =
    result.winner === "DRAW"
      ? "HÒA TRẬN!"
      : `${result.fullLoadouts[result.winner].name} (${result.winner.toUpperCase()}) CHIẾN THẮNG!`;

  return (
    <div className="overlay">
      <div className="modal-card">
        <div style={{ textAlign: "center" }}>
          <div className="badge badge-ready" style={{ marginBottom: 8 }}>
            {REASON_LABELS[result.reason]} • {result.durationSec}s
          </div>
          <h2 style={{ margin: "4px 0 8px", fontSize: 26 }}>{title}</h2>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
            Mở khóa toàn bộ thông số & bộ kỹ năng của cả 2 nhân vật để cùng phân tích khắc chế.
          </p>
        </div>

        <div className="compare-grid">
          {(["coder1", "coder2"] as const).map((slot) => {
            const loadout = result.fullLoadouts[slot];
            const st = result.stats[slot];
            const isWin = result.winner === slot;
            return (
              <div
                key={slot}
                className="card"
                style={{
                  borderColor: isWin ? loadout.color : "var(--border)",
                  background: "var(--surface-2)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {(() => {
                      const url = getFighterAvatarUrl(loadout.name);
                      return url ? (
                        <img src={url} alt={loadout.name} className="hud-avatar" style={{ borderColor: loadout.color }} />
                      ) : (
                        <div className="hud-avatar-fallback" style={{ borderColor: loadout.color, background: loadout.color }}>
                          {getFighterInitials(loadout.name)}
                        </div>
                      );
                    })()}
                    <strong style={{ color: loadout.color, fontSize: 15 }}>
                      {loadout.name} ({slot.toUpperCase()})
                    </strong>
                  </div>
                  {isWin && <span className="badge badge-online">THẮNG</span>}
                </div>

                <div className="stat-grid mono" style={{ marginTop: 8 }}>
                  <div className="stat-chip">
                    <div className="label">HP</div>
                    <div className="val">{loadout.derivedStats.maxHp}</div>
                  </div>
                  <div className="stat-chip">
                    <div className="label">Speed</div>
                    <div className="val">{loadout.derivedStats.moveSpeed}</div>
                  </div>
                  <div className="stat-chip">
                    <div className="label">Mana/s</div>
                    <div className="val">{loadout.derivedStats.manaRegen}</div>
                  </div>
                </div>

                <div style={{ marginTop: 10, fontSize: 12, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }} className="mono">
                  <span>Sát thương: <strong>{st.damageDealt}</strong></span>
                  <span>Chặn khiên: <strong>{st.damageBlocked}</strong></span>
                  <span>Trúng chiêu: <strong>{st.hitsLanded}</strong></span>
                  <span>Quá tải CPU: <strong style={{ color: st.cpuOverloads > 0 ? "#f87171" : "inherit" }}>{st.cpuOverloads}</strong></span>
                  <span style={{ gridColumn: "span 2" }}>
                    Hook TB: <strong>{st.avgHookMs} ms</strong>
                  </span>
                </div>

                <div style={{ marginTop: 10 }}>
                  {loadout.skills.map((sk, idx) => (
                    <div className="skill-card" key={idx} style={{ borderLeftColor: sk.color, background: "var(--surface)" }}>
                      <div className="skill-card-head">
                        <span>
                          [{SKILL_HOTKEYS[idx]}] {sk.name}
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                          {sk.type}
                        </span>
                      </div>
                      <div className="skill-card-meta mono">
                        <span>Mana {sk.cost.mana}</span>
                        <span>CD {sk.cost.cooldown}s</span>
                        <span>Cast {sk.cost.castTime}s</span>
                        <span>Pwr {sk.cost.powerScore}</span>
                      </div>
                    </div>
                  ))}
                  <div className="skill-card" style={{ borderLeftColor: "var(--amber)", background: "var(--surface)" }}>
                    <div className="skill-card-head">
                      <span>[Nội tại] {loadout.passive.name}</span>
                      <span className="mono" style={{ fontSize: 10, color: "var(--amber)" }}>
                        {loadout.passive.trigger}
                      </span>
                    </div>
                    <div className="skill-card-meta mono">
                      <span>CD {loadout.passive.cooldown}s</span>
                      <span>{loadout.passive.action.type}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 18 }}>
          {!isSpectator && (
            <button
              className={`btn ${myRematch ? "btn-danger" : "btn-success"}`}
              onClick={() => onRematch(!myRematch)}
            >
              {myRematch
                ? "Hủy đấu lại (chờ đối thủ...)"
                : "Đấu lại ngay (Rematch)"}
            </button>
          )}
          <button className="btn btn-primary" onClick={onBackToWorkshop}>
            {isSpectator ? "Đóng kết quả" : "Quay về Xưởng chỉnh code"}
          </button>
        </div>
      </div>
    </div>
  );
}
