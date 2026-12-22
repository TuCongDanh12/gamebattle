import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import type { UserSlot } from "@arena/shared";

export interface ServerConfig {
  port: number;
  host: string;
  jwtSecret: string;
  passwordHashes: Record<UserSlot, string>;
  fightersDir: string;
  supabaseUrl?: string;
  supabaseServiceKey?: string;
}

function readDotEnvFile(envPath: string): Record<string, string> {
  if (!fs.existsSync(envPath)) return {};
  const result: Record<string, string> = {};
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function loadConfig(envOverride?: NodeJS.ProcessEnv): ServerConfig {
  const envFile = envOverride ? {} : readDotEnvFile(path.resolve(process.cwd(), ".env"));
  const env = envOverride ?? { ...envFile, ...process.env };

  const port = Number(env.PORT ?? 3000);
  const host = env.HOST ?? "0.0.0.0";
  const jwtSecret = env.JWT_SECRET ?? "arena-battle-dev-secret-change-me";
  const coder1Pass = env.CODER1_PASS ?? "coder1pass";
  const coder2Pass = env.CODER2_PASS ?? "coder2pass";

  if (!envOverride && (!env.JWT_SECRET || !env.CODER1_PASS || !env.CODER2_PASS)) {
    console.warn(
      "[config] Đang dùng JWT_SECRET hoặc mật khẩu mặc định (coder1pass / coder2pass). Hãy tạo file .env khi chạy Internet!",
    );
  }

  return {
    port: Number.isFinite(port) ? port : 3000,
    host,
    jwtSecret,
    passwordHashes: {
      coder1: bcrypt.hashSync(coder1Pass, 8),
      coder2: bcrypt.hashSync(coder2Pass, 8),
    },
    fightersDir: path.resolve(process.cwd(), "server", "storage", "fighters"),
    supabaseUrl: env.SUPABASE_URL?.trim() || undefined,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined,
  };
}
