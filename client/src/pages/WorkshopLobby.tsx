import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import {
  SKILL_HOTKEYS,
  type FighterCompiledSummary,
  type FighterRosterItem,
  type LobbyStatusPayload,
  type UserSlot,
} from "@arena/shared";
import sdkDts from "../../../shared/sdk.d.ts.txt?raw";
import {
  createFighter,
  deleteFighter,
  fetchFighter,
  fetchTemplate,
  listFighters,
  saveFighter,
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fighterName, setFighterName] = useState("");
  const [code, setCode] = useState("");
  const [summary, setSummary] = useState<FighterCompiledSummary | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [consoleLines, setConsoleLines] = useState<{ kind: "ok" | "err" | "info"; text: string }[]>(
    [{ kind: "info", text: "Sẵn sàng. Hãy viết mã nhân vật bằng @arena/sdk rồi bấm \"Kiểm tra & Lưu\"." }],
  );
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [dummyMoving, setDummyMoving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const myState = lobbyStatus[mySlot];
  const isLocked = myState.isReady || lobbyStatus.matchInProgress;

  async function refreshRoster(selectAfter?: string | null) {
    try {
      const list = await listFighters();
      setRoster(list.fighters);
      setActiveId(list.activeId);
      const targetId =
        selectAfter ??
        (selectedId && list.fighters.some((f) => f.id === selectedId) ? selectedId : null) ??
        list.activeId ??
        list.fighters[0]?.id ??
        null;
      if (targetId) {
        await loadOne(targetId);
      } else {
        setSelectedId(null);
        setCode("");
        setSummary(null);
      }
    } catch (err) {
      pushConsole("err", `Lỗi tải danh sách nhân vật: ${String(err)}`);
    }
  }

  async function loadOne(id: string) {
    const detail = await fetchFighter(id);
    setSelectedId(detail.id);
    setFighterName(detail.displayName);
    setCode(detail.code);
    setSummary(detail.verifiedSummary);
    setLastSavedAt(detail.lastSavedAt);
  }

  useEffect(() => {
    void refreshRoster();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pushConsole(kind: "ok" | "err" | "info", text: string) {
    const stamp = new Date().toLocaleTimeString("vi-VN");
    setConsoleLines((prev) => [...prev.slice(-40), { kind, text: `[${stamp}] ${text}` }]);
  }

  const handleEditorMount: OnMount = (_editor, monaco) => {
    const ts = monaco.languages.typescript;
    ts.typescriptDefaults.setCompilerOptions({
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      strict: true,
      noEmit: true,
      allowNonTsExtensions: true,
    });
    ts.typescriptDefaults.addExtraLib(
      sdkDts,
      "file:///node_modules/@types/@arena/sdk/index.d.ts",
    );
  };

  async function handleSave() {
    if (!selectedId || isLocked) return;
    setSaving(true);
    try {
      const res = await saveFighter(selectedId, code, fighterName);
      if (res.ok) {
        setSummary(res.summary);
        setFighterName(res.displayName);
        setLastSavedAt(res.lastSavedAt);
        pushConsole(
          "ok",
          `Lưu & kiểm duyệt thành công "${res.summary.name}" (HP ${res.summary.derivedStats.maxHp}, Speed ${res.summary.derivedStats.moveSpeed}, Mana Regen ${res.summary.derivedStats.manaRegen}/s).`,
        );
        const list = await listFighters();
        setRoster(list.fighters);
        setActiveId(list.activeId);
      } else {
        for (const err of res.errors) {
          pushConsole("err", err);
        }
      }
    } catch (err) {
      pushConsole("err", `Lỗi kết nối Server khi lưu: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleSelectActive(id: string) {
    if (isLocked) return;
    try {
      await selectActiveFighter(id);
      setActiveId(id);
      pushConsole("ok", "Đã chọn nhân vật này làm nhân vật thi đấu chính (Active).");
    } catch (err) {
      pushConsole("err", (err as { error?: string })?.error ?? "Không thể chọn nhân vật");
    }
  }

  async function handleCreateFighter() {
    if (creating) return;
    setCreating(true);
    try {
      const name = newName.trim() || `Nhân vật #${roster.length + 1}`;
      const created = await createFighter(name);
      setNewName("");
      await refreshRoster(created.id);
      pushConsole("ok", `Đã tạo nhân vật mới "${created.displayName}" từ mẫu chuẩn.`);
    } catch (err) {
      pushConsole("err", (err as { error?: string })?.error ?? "Không thể tạo nhân vật mới");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteSelected(id: string) {
    if (isLocked) return;
    if (!window.confirm("Bạn chắc chắn muốn xóa nhân vật này?")) return;
    try {
      await deleteFighter(id);
      pushConsole("info", "Đã xóa nhân vật.");
      await refreshRoster(null);
    } catch (err) {
      pushConsole("err", (err as { error?: string })?.error ?? "Không thể xóa nhân vật");
    }
  }

  async function handleResetTemplate() {
    if (isLocked) return;
    try {
      const res = await fetchTemplate();
      setCode(res.code);
      pushConsole("info", "Đã nạp lại mã mẫu chuẩn (chưa lưu).");
    } catch (err) {
      pushConsole("err", `Không tải được mẫu chuẩn: ${String(err)}`);
    }
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCode(reader.result);
        pushConsole("info", `Đã nạp file "${file.name}". Hãy bấm "Kiểm tra & Lưu".`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function handleExportFile() {
    const blob = new Blob([code], { type: "text/typescript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(fighterName || selectedId || "fighter").replace(/[^a-zA-Z0-9_-]/g, "_")}.ts`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeEntry = roster.find((r) => r.id === activeId);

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
          {isLocked && <span className="badge badge-warn">ĐÃ KHÓA BÀI</span>}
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

      <div className="workshop-grid">
        {/* Cột trái 70%: Monaco Editor + Console */}
        <div className="editor-pane">
          <div className="editor-toolbar">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>Đang sửa:</span>
              <input
                className="text-input"
                style={{ width: 190, marginBottom: 0, padding: "5px 9px", fontSize: 13 }}
                value={fighterName}
                onChange={(e) => setFighterName(e.target.value)}
                disabled={isLocked || !selectedId}
                placeholder="Tên nhân vật"
              />
              {selectedId === activeId && (
                <span className="badge badge-online">ĐANG CHỌN ĐẤU</span>
              )}
              {selectedId && selectedId !== activeId && (
                <button
                  className="btn btn-sm btn-success"
                  disabled={isLocked}
                  onClick={() => void handleSelectActive(selectedId)}
                >
                  Chọn đấu nhân vật này
                </button>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <button className="btn btn-sm" disabled={isLocked} onClick={() => void handleResetTemplate()}>
                Tải mẫu chuẩn
              </button>
              <button className="btn btn-sm" disabled={isLocked} onClick={() => fileInputRef.current?.click()}>
                Nạp .ts
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".ts,.txt"
                style={{ display: "none" }}
                onChange={handleImportFile}
              />
              <button className="btn btn-sm" onClick={handleExportFile}>
                Tải về .ts
              </button>
            </div>
          </div>

          <div className="editor-container">
            <Editor
              height="100%"
              language="typescript"
              theme="vs-dark"
              value={code}
              onChange={(val) => setCode(val ?? "")}
              onMount={handleEditorMount}
              options={{
                readOnly: isLocked || !selectedId,
                fontSize: 13,
                minimap: { enabled: false },
                automaticLayout: true,
                scrollBeyondLastLine: false,
                tabSize: 2,
              }}
            />
          </div>

          <div className="console-panel mono">
            {consoleLines.map((line, i) => (
              <div
                key={i}
                style={{
                  color:
                    line.kind === "err"
                      ? "#fca5a5"
                      : line.kind === "ok"
                        ? "#6ee7b7"
                        : "#94a3b8",
                }}
              >
                {line.text}
              </div>
            ))}
            {lobbyError && <div style={{ color: "#fca5a5" }}>[Lobby] {lobbyError}</div>}
          </div>
        </div>

        {/* Cột phải 30%: Roster + Phân tích + Ghép trận */}
        <div className="sidebar-pane">
          {/* Danh sách nhân vật của chính mình */}
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 13 }}>Kho nhân vật của bạn ({roster.length})</strong>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <input
                className="text-input"
                style={{ marginBottom: 0, padding: "6px 8px", fontSize: 12 }}
                placeholder="Tên nhân vật mới..."
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={isLocked}
              />
              <button
                className="btn btn-sm btn-primary"
                disabled={isLocked || creating}
                onClick={() => void handleCreateFighter()}
                style={{ whiteSpace: "nowrap" }}
              >
                + Tạo mới
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8, maxHeight: 150, overflowY: "auto" }}>
              {roster.map((item) => {
                const isSel = item.id === selectedId;
                const isAct = item.id === activeId;
                return (
                  <div
                    key={item.id}
                    onClick={() => void loadOne(item.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "6px 8px",
                      borderRadius: 7,
                      cursor: "pointer",
                      background: isSel ? "rgba(56,189,248,0.12)" : "var(--surface-2)",
                      border: `1px solid ${isSel ? "var(--c1)" : "var(--border)"}`,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      {(() => {
                        const url = getFighterAvatarUrl(item.displayName);
                        return url ? (
                          <img src={url} alt={item.displayName} className="roster-avatar" />
                        ) : (
                          <span className="roster-avatar-fallback">
                            {getFighterInitials(item.displayName)}
                          </span>
                        );
                      })()}
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          flexShrink: 0,
                          background: item.hasValidFighter ? "var(--green)" : "var(--red)",
                        }}
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: isAct ? 700 : 500 }}>
                        {item.displayName}
                      </span>
                      {isAct && (
                        <span className="badge badge-online" style={{ fontSize: 9, padding: "1px 5px" }}>
                          ACTIVE
                        </span>
                      )}
                    </div>
                    {!isLocked && roster.length > 1 && (
                      <button
                        className="btn btn-sm btn-danger"
                        style={{ padding: "2px 6px", fontSize: 10 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteSelected(item.id);
                        }}
                        title="Xóa nhân vật"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Kiểm tra & lưu + Bảng chỉ số */}
          <div className="card">
            <button
              className="btn btn-primary"
              style={{ width: "100%", padding: "10px 14px" }}
              disabled={isLocked || saving || !selectedId}
              onClick={() => void handleSave()}
            >
              {saving ? "Đang biên dịch Sandbox..." : "Kiểm tra & Lưu"}
            </button>
            {lastSavedAt && (
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 5, textAlign: "center" }}>
                Lưu lúc {new Date(lastSavedAt).toLocaleTimeString("vi-VN")}
              </div>
            )}

            {summary ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                  {(() => {
                    const url = getFighterAvatarUrl(summary.name);
                    return url ? (
                      <img src={url} alt={summary.name} className="hud-avatar" style={{ borderColor: summary.color }} />
                    ) : (
                      <div className="hud-avatar-fallback" style={{ borderColor: summary.color, background: summary.color }}>
                        {getFighterInitials(summary.name)}
                      </div>
                    );
                  })()}
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: summary.color }}>
                      {summary.name}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      Đã biên dịch Sandbox hợp lệ
                    </div>
                  </div>
                </div>
                <div className="stat-grid mono">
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
                <div style={{ marginTop: 8 }}>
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
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
                Chưa có bản biên dịch hợp lệ cho nhân vật đang mở.
              </div>
            )}
          </div>

          {/* Phòng tập hình nộm */}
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
              Mở phòng tập ({activeEntry?.displayName ?? "—"})
            </button>
          </div>

          {/* Trạng thái đối thủ & Sẵn sàng */}
          <div className="card">
            <strong style={{ fontSize: 13 }}>Trạng thái Phòng chờ</strong>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{mySlot === "coder1" ? "Coder 1 (Bạn)" : "Coder 1"}</span>
                <span className={`badge ${lobbyStatus.coder1.online ? "badge-online" : "badge-offline"}`}>
                  {lobbyStatus.coder1.online
                    ? lobbyStatus.coder1.isReady
                      ? "ĐÃ SẴN SÀNG"
                      : "ĐANG CODE"
                    : "OFFLINE"}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{mySlot === "coder2" ? "Coder 2 (Bạn)" : "Coder 2"}</span>
                <span className={`badge ${lobbyStatus.coder2.online ? "badge-online" : "badge-offline"}`}>
                  {lobbyStatus.coder2.online
                    ? lobbyStatus.coder2.isReady
                      ? "ĐÃ SẴN SÀNG"
                      : "ĐANG CODE"
                    : "OFFLINE"}
                </span>
              </div>
            </div>
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
              Nhân vật xuất trận: <strong style={{ color: "var(--text)" }}>{activeEntry?.displayName ?? "Chưa chọn"}</strong>
            </div>

            <button
              className={`btn ${myState.isReady ? "btn-danger" : "btn-success"}`}
              style={{ width: "100%", marginTop: 10, padding: "11px 14px" }}
              disabled={(!myState.hasValidFighter && !myState.isReady) || lobbyStatus.matchInProgress}
              onClick={() => onSetReady(!myState.isReady)}
            >
              {myState.isReady
                ? "Hủy sẵn sàng"
                : "Khóa bài & Sẵn sàng (Ready)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
