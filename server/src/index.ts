import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server as SocketIOServer } from "socket.io";
import type {
  FighterDetailResponse,
  FighterListResponse,
  FighterMeResponse,
  FighterSaveResponse,
  UserSlot,
} from "@arena/shared";
import { loadConfig } from "./config.js";
import { createAuthRouter } from "./auth/authRoutes.js";
import { requireFighterAuth } from "./auth/authMiddleware.js";
import { FighterCompiler } from "./compiler/FighterCompiler.js";
import { FighterStorage, getStarterTemplate, type FighterRepository } from "./compiler/fighterStorage.js";
import { SupabaseFighterStorage } from "./compiler/SupabaseFighterStorage.js";
import { MatchManager, type CompiledFighterEntry } from "./sockets/MatchManager.js";

export interface AppServerOptions {
  envOverride?: NodeJS.ProcessEnv;
  fightersDirOverride?: string;
  countdownSecOverride?: number;
  disconnectPauseSecOverride?: number;
  serveClientDist?: boolean;
}

export async function createAppServer(options: AppServerOptions = {}) {
  const config = loadConfig(options.envOverride);
  if (options.fightersDirOverride) {
    config.fightersDir = options.fightersDirOverride;
  }

  const useSupabase =
    !options.fightersDirOverride &&
    Boolean(config.supabaseUrl && config.supabaseServiceKey);
  const storage: FighterRepository = useSupabase
    ? new SupabaseFighterStorage(config.supabaseUrl!, config.supabaseServiceKey!)
    : new FighterStorage(config.fightersDir);
  if (useSupabase) {
    console.log("[storage] Đang lưu kho nhân vật trên Supabase Postgres (vĩnh viễn, 0đ).");
  } else {
    console.log(`[storage] Đang lưu kho nhân vật tại ổ đĩa local: ${config.fightersDir}`);
  }
  await storage.ensureInitialized();
  const compiler = new FighterCompiler();

  // Cache compiled fighters by `${slot}:${fighterId}`
  const compiledCache = new Map<string, CompiledFighterEntry>();
  const activeIdCache: Record<UserSlot, string | null> = { coder1: null, coder2: null };

  const cacheKey = (slot: UserSlot, id: string) => `${slot}:${id}`;

  async function warmUpSlot(slot: UserSlot): Promise<void> {
    const index = await storage.listFighters(slot);
    activeIdCache[slot] = index.activeId;
    for (const entry of index.fighters) {
      const stored = await storage.loadFighter(slot, entry.id);
      if (!stored) continue;
      const compiled = await compiler.compile(stored.code);
      if (compiled.ok) {
        compiledCache.set(cacheKey(slot, entry.id), {
          id: entry.id,
          compiledJs: compiled.compiledJs,
          summary: compiled.summary,
        });
      }
    }
  }

  await Promise.all([warmUpSlot("coder1"), warmUpSlot("coder2")]);

  const app = express();
  app.use(express.json({ limit: "256kb" }));

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: "*" },
  });

  const matchManager = new MatchManager({
    io,
    jwtSecret: config.jwtSecret,
    getActiveCompiled: (slot) => {
      const id = activeIdCache[slot];
      if (!id) return null;
      return compiledCache.get(cacheKey(slot, id)) ?? null;
    },
    countdownSec: options.countdownSecOverride,
    disconnectPauseSec: options.disconnectPauseSecOverride,
  });

  app.use("/api/auth", createAuthRouter(config));
  const auth = requireFighterAuth(config);

  app.get("/api/fighter/template", auth, (req, res) => {
    res.json({ code: getStarterTemplate(req.user!.userId) });
  });

  // Backward-compatible active fighter endpoints
  app.get("/api/fighter/me", auth, async (req, res) => {
    const slot = req.user!.userId;
    const active = await storage.loadActive(slot);
    const cached = active ? compiledCache.get(cacheKey(slot, active.id)) ?? null : null;
    const response: FighterMeResponse = {
      activeId: active?.id ?? null,
      code: active?.code ?? getStarterTemplate(slot),
      verifiedSummary: cached?.summary ?? null,
      lastSavedAt: active?.lastSavedAt ?? null,
    };
    res.json(response);
  });

  app.post("/api/fighter/save", auth, async (req, res) => {
    const slot = req.user!.userId;
    const active = await storage.loadActive(slot);
    if (!active) {
      const resp: FighterSaveResponse = { ok: false, errors: ["Chưa chọn nhân vật nào để lưu"] };
      res.status(400).json(resp);
      return;
    }
    if (matchManager.isLockedForEdit(slot)) {
      res.status(409).json({ ok: false, errors: ["Không thể sửa code khi đang Sẵn sàng hoặc trong trận đấu"] });
      return;
    }
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = await compiler.compile(code);
    if (!result.ok) {
      res.status(400).json({ ok: false, errors: result.errors } satisfies FighterSaveResponse);
      return;
    }
    const saved = await storage.saveFighter(slot, active.id, code, result.summary.name);
    compiledCache.set(cacheKey(slot, active.id), {
      id: active.id,
      compiledJs: result.compiledJs,
      summary: result.summary,
    });
    activeIdCache[slot] = active.id;
    matchManager.notifyFighterUpdated(slot);
    res.json({
      ok: true,
      id: saved.id,
      displayName: saved.displayName,
      summary: result.summary,
      lastSavedAt: saved.lastSavedAt ?? new Date().toISOString(),
    } satisfies FighterSaveResponse);
  });

  // Multi-fighter roster endpoints (strictly scoped to JWT user)
  app.post("/api/fighters/reload", auth, async (req, res) => {
    const slot = req.user!.userId;
    if (storage instanceof FighterStorage) {
      await storage.syncFromDisk(slot);
    }
    const index = await storage.listFighters(slot);
    // Clear previous compiled cache entries for this slot before recompiling all
    for (const key of Array.from(compiledCache.keys())) {
      if (key.startsWith(`${slot}:`)) compiledCache.delete(key);
    }
    activeIdCache[slot] = index.activeId;
    const errorsById: Record<string, string[]> = {};
    for (const entry of index.fighters) {
      const stored = await storage.loadFighter(slot, entry.id);
      if (!stored) continue;
      const compiled = await compiler.compile(stored.code);
      if (compiled.ok) {
        compiledCache.set(cacheKey(slot, entry.id), {
          id: entry.id,
          compiledJs: compiled.compiledJs,
          summary: compiled.summary,
        });
        if (stored.displayName !== compiled.summary.name) {
          await storage.saveFighter(slot, entry.id, stored.code, compiled.summary.name).catch(() => {});
          entry.displayName = compiled.summary.name;
        }
      } else {
        errorsById[entry.id] = compiled.errors;
      }
    }
    matchManager.notifyFighterUpdated(slot);
    res.json({
      activeId: index.activeId,
      fighters: index.fighters.map((entry) => {
        const cached = compiledCache.get(cacheKey(slot, entry.id)) ?? null;
        return {
          id: entry.id,
          displayName: cached?.summary.name ?? entry.displayName,
          hasValidFighter: cached !== null,
          verifiedSummary: cached?.summary ?? null,
          lastSavedAt: entry.lastSavedAt,
        };
      }),
      errors: errorsById,
    });
  });

  app.get("/api/fighters", auth, async (req, res) => {
    const slot = req.user!.userId;
    const index = await storage.listFighters(slot);
    activeIdCache[slot] = index.activeId;
    const response: FighterListResponse = {
      activeId: index.activeId,
      fighters: index.fighters.map((entry) => {
        const cached = compiledCache.get(cacheKey(slot, entry.id)) ?? null;
        return {
          id: entry.id,
          displayName: entry.displayName,
          hasValidFighter: cached !== null,
          verifiedSummary: cached?.summary ?? null,
          lastSavedAt: entry.lastSavedAt,
        };
      }),
    };
    res.json(response);
  });

  app.post("/api/fighters", auth, async (req, res) => {
    const slot = req.user!.userId;
    const rawName = typeof req.body?.displayName === "string" ? req.body.displayName : "Nhân vật mới";
    const providedCode = typeof req.body?.code === "string" ? req.body.code : undefined;
    try {
      const codeToUse = providedCode !== undefined ? providedCode : getStarterTemplate(slot);
      const compiled = await compiler.compile(codeToUse);
      if (providedCode !== undefined && !compiled.ok) {
        res.status(400).json({ error: compiled.errors.join("; "), errors: compiled.errors });
        return;
      }
      const created = await storage.createFighter(slot, rawName, codeToUse);
      if (compiled.ok) {
        compiledCache.set(cacheKey(slot, created.id), {
          id: created.id,
          compiledJs: compiled.compiledJs,
          summary: compiled.summary,
        });
      }
      const index = await storage.listFighters(slot);
      activeIdCache[slot] = index.activeId;
      matchManager.notifyFighterUpdated(slot);
      res.json({
        id: created.id,
        displayName: created.displayName,
        code: created.code,
        verifiedSummary: compiled.ok ? compiled.summary : null,
        lastSavedAt: created.lastSavedAt,
      } satisfies FighterDetailResponse);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/fighters/:id", auth, async (req, res) => {
    const slot = req.user!.userId;
    try {
      const id = storage.sanitizeId(String(req.params.id));
      const fighter = await storage.loadFighter(slot, id);
      if (!fighter) {
        res.status(404).json({ error: "Không tìm thấy nhân vật" });
        return;
      }
      const cached = compiledCache.get(cacheKey(slot, fighter.id)) ?? null;
      res.json({
        id: fighter.id,
        displayName: fighter.displayName,
        code: fighter.code,
        verifiedSummary: cached?.summary ?? null,
        lastSavedAt: fighter.lastSavedAt,
      } satisfies FighterDetailResponse);
    } catch {
      res.status(400).json({ error: "ID nhân vật không hợp lệ" });
    }
  });

  app.post("/api/fighters/:id/save", auth, async (req, res) => {
    const slot = req.user!.userId;
    let id: string;
    try {
      id = storage.sanitizeId(String(req.params.id));
    } catch {
      res.status(400).json({ ok: false, errors: ["ID nhân vật không hợp lệ"] });
      return;
    }
    if (matchManager.isLockedForEdit(slot) && activeIdCache[slot] === id) {
      res.status(409).json({
        ok: false,
        errors: ["Không thể sửa nhân vật đang khóa Sẵn sàng hoặc đang trong trận đấu"],
      });
      return;
    }
    const existing = await storage.loadFighter(slot, id);
    if (!existing) {
      res.status(404).json({ ok: false, errors: ["Không tìm thấy nhân vật"] });
      return;
    }
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = await compiler.compile(code);
    if (!result.ok) {
      res.status(400).json({ ok: false, errors: result.errors } satisfies FighterSaveResponse);
      return;
    }
    const requestedName =
      typeof req.body?.displayName === "string" && req.body.displayName.trim()
        ? req.body.displayName.trim()
        : result.summary.name;
    const saved = await storage.saveFighter(slot, id, code, requestedName);
    compiledCache.set(cacheKey(slot, id), {
      id,
      compiledJs: result.compiledJs,
      summary: result.summary,
    });
    matchManager.notifyFighterUpdated(slot);
    res.json({
      ok: true,
      id: saved.id,
      displayName: saved.displayName,
      summary: result.summary,
      lastSavedAt: saved.lastSavedAt ?? new Date().toISOString(),
    } satisfies FighterSaveResponse);
  });

  app.post("/api/fighters/:id/select", auth, async (req, res) => {
    const slot = req.user!.userId;
    if (matchManager.isLockedForEdit(slot)) {
      res.status(409).json({ error: "Hãy hủy Sẵn sàng trước khi đổi nhân vật thi đấu" });
      return;
    }
    try {
      const id = storage.sanitizeId(String(req.params.id));
      const ok = await storage.setActiveFighter(slot, id);
      if (!ok) {
        res.status(404).json({ error: "Không tìm thấy nhân vật" });
        return;
      }
      activeIdCache[slot] = id;
      matchManager.notifyFighterUpdated(slot);
      res.json({ ok: true, activeId: id });
    } catch {
      res.status(400).json({ error: "ID nhân vật không hợp lệ" });
    }
  });

  app.delete("/api/fighters/:id", auth, async (req, res) => {
    const slot = req.user!.userId;
    if (matchManager.isLockedForEdit(slot)) {
      res.status(409).json({ error: "Hãy hủy Sẵn sàng trước khi xóa nhân vật" });
      return;
    }
    try {
      const id = storage.sanitizeId(String(req.params.id));
      const result = await storage.deleteFighter(slot, id);
      if (!result.ok) {
        res.status(404).json({ error: "Không tìm thấy nhân vật" });
        return;
      }
      compiledCache.delete(cacheKey(slot, id));
      activeIdCache[slot] = result.activeId;
      matchManager.notifyFighterUpdated(slot);
      res.json({ ok: true, activeId: result.activeId });
    } catch {
      res.status(400).json({ error: "ID nhân vật không hợp lệ" });
    }
  });

  // Serve client static build
  if (options.serveClientDist !== false) {
    const clientDist = path.resolve(process.cwd(), "client", "dist");
    if (fs.existsSync(clientDist)) {
      app.use(express.static(clientDist));
      app.get("*", (req, res, next) => {
        if (req.path.startsWith("/api/") || req.path.startsWith("/socket.io")) {
          return next();
        }
        res.sendFile(path.join(clientDist, "index.html"));
      });
    }
  }

  return {
    app,
    httpServer,
    io,
    config,
    matchManager,
    close: async () => {
      await matchManager.dispose();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  createAppServer().then(({ httpServer, config }) => {
    httpServer.listen(config.port, config.host, () => {
      console.log(`Arena Battle Online Server chạy tại http://${config.host}:${config.port}`);
    });
  });
}
