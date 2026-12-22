import { useState, type FormEvent } from "react";
import { login } from "../services/api";

interface LoginPageProps {
  onLoginFighter: (token: string, userId: "coder1" | "coder2") => void;
  onEnterSpectator: () => void;
}

export default function LoginPage({ onLoginFighter, onEnterSpectator }: LoginPageProps) {
  const [username, setUsername] = useState<"coder1" | "coder2">("coder1");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await login(username, password);
      onLoginFighter(res.token, res.userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể đăng nhập");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="badge badge-ready" style={{ marginBottom: 10 }}>
          ARENA BATTLE ONLINE • 60 FPS
        </div>
        <h1 className="login-title">Đấu trường Lập trình viên</h1>
        <p className="login-sub">
          Đăng nhập để thiết kế nhiều nhân vật TypeScript riêng và đối kháng thời gian thực.
        </p>

        <form onSubmit={handleSubmit}>
          <label className="field-label">Chọn tài khoản</label>
          <div className="slot-picker">
            <button
              type="button"
              className={`slot-btn ${username === "coder1" ? "active-c1" : ""}`}
              onClick={() => setUsername("coder1")}
            >
              Coder 1
            </button>
            <button
              type="button"
              className={`slot-btn ${username === "coder2" ? "active-c2" : ""}`}
              onClick={() => setUsername("coder2")}
            >
              Coder 2
            </button>
          </div>

          <label className="field-label" htmlFor="login-pass">
            Mật khẩu
          </label>
          <input
            id="login-pass"
            className="text-input"
            type="password"
            placeholder="Nhập mật khẩu (mặc định: coder1pass / coder2pass)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            required
          />

          {error && <div className="error-box">{error}</div>}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", padding: "11px 16px" }}
            disabled={loading}
          >
            {loading ? "Đang xác thực..." : `Đăng nhập (${username})`}
          </button>
        </form>

        <div style={{ margin: "16px 0", borderTop: "1px solid var(--border)" }} />

        <button
          type="button"
          className="btn"
          style={{ width: "100%" }}
          onClick={onEnterSpectator}
        >
          Vào xem trận đấu (Khán giả)
        </button>
      </div>
    </div>
  );
}
