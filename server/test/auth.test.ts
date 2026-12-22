import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import type { AddressInfo } from "node:net";
import { loadConfig } from "../src/config.js";
import { createAuthRouter } from "../src/auth/authRoutes.js";
import { requireFighterAuth } from "../src/auth/authMiddleware.js";
import { FighterStorage } from "../src/compiler/fighterStorage.js";

async function withTestServer(
  fn: (baseUrl: string, storage: FighterStorage) => Promise<void>,
): Promise<void> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "arena-auth-test-"));
  const config = loadConfig({
    PORT: "0",
    HOST: "127.0.0.1",
    JWT_SECRET: "test-secret-key-123",
    CODER1_PASS: "pass1",
    CODER2_PASS: "pass2",
  });
  const storage = new FighterStorage(tmpDir);
  await storage.ensureInitialized();

  const app = express();
  app.use(express.json());
  app.use("/api/auth", createAuthRouter(config));

  const auth = requireFighterAuth(config);
  app.get("/api/fighter/me", auth, async (req, res) => {
    const slot = req.user!.userId;
    const active = await storage.loadActive(slot);
    res.json({
      activeId: active?.id ?? null,
      code: active?.code ?? "",
      lastSavedAt: active?.lastSavedAt ?? null,
    });
  });

  app.get("/api/fighters", auth, async (req, res) => {
    const list = await storage.listFighters(req.user!.userId);
    res.json(list);
  });

  app.post("/api/fighters", auth, async (req, res) => {
    const created = await storage.createFighter(
      req.user!.userId,
      typeof req.body?.displayName === "string" ? req.body.displayName : "New Fighter",
      typeof req.body?.code === "string" ? req.body.code : undefined,
    );
    res.json(created);
  });

  app.post("/api/fighters/:id/select", auth, async (req, res) => {
    const ok = await storage.setActiveFighter(req.user!.userId, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ ok: true, activeId: req.params.id });
  });

  app.post("/api/fighter/save", auth, async (req, res) => {
    const slot = req.user!.userId;
    const active = await storage.loadActive(slot);
    if (!active) {
      res.status(404).json({ error: "No active fighter" });
      return;
    }
    await storage.saveFighter(slot, active.id, String(req.body?.code ?? ""));
    res.json({ ok: true });
  });

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`, storage);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

describe("auth & multi-fighter storage isolation", () => {
  it("logs in coder1/coder2 and rejects invalid credentials", async () => {
    await withTestServer(async (baseUrl) => {
      const okRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "coder1", password: "pass1" }),
      });
      assert.equal(okRes.status, 200);
      const data = (await okRes.json()) as { token: string; userId: string; role: string };
      assert.ok(data.token.length > 10);
      assert.equal(data.userId, "coder1");
      assert.equal(data.role, "FIGHTER");

      const badRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "coder1", password: "wrong" }),
      });
      assert.equal(badRes.status, 401);
    });
  });

  it("rejects missing or forged JWT and isolates coder1 from coder2", async () => {
    await withTestServer(async (baseUrl, storage) => {
      const noToken = await fetch(`${baseUrl}/api/fighter/me`);
      assert.equal(noToken.status, 401);

      const badToken = await fetch(`${baseUrl}/api/fighter/me`, {
        headers: { Authorization: "Bearer invalid.jwt.token" },
      });
      assert.equal(badToken.status, 401);

      const login1 = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "coder1", password: "pass1" }),
      });
      const { token: token1 } = (await login1.json()) as { token: string };

      const c2Before = await storage.loadActive("coder2");
      assert.ok(c2Before);

      // Even if coder1 tries to spoof userId=coder2 in query or body, only coder1 is modified
      const spoofGet = await fetch(`${baseUrl}/api/fighter/me?userId=coder2`, {
        headers: { Authorization: `Bearer ${token1}` },
      });
      assert.equal(spoofGet.status, 200);
      const c1Data = (await spoofGet.json()) as { code: string };
      assert.notEqual(c1Data.code, c2Before.code);

      await fetch(`${baseUrl}/api/fighter/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token1}`,
        },
        body: JSON.stringify({ userId: "coder2", code: "// coder1 edited" }),
      });
      const c2After = await storage.loadActive("coder2");
      assert.equal(c2After?.code, c2Before.code);
      const c1After = await storage.loadActive("coder1");
      assert.equal(c1After?.code, "// coder1 edited");
    });
  });

  it("supports creating, listing, and switching multiple fighters per coder", async () => {
    await withTestServer(async (baseUrl, storage) => {
      const login1 = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "coder1", password: "pass1" }),
      });
      const { token: token1 } = (await login1.json()) as { token: string };

      const createRes = await fetch(`${baseUrl}/api/fighters`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token1}`,
        },
        body: JSON.stringify({ displayName: "Sniper V2" }),
      });
      assert.equal(createRes.status, 200);
      const created = (await createRes.json()) as { id: string; displayName: string };
      assert.equal(created.displayName, "Sniper V2");

      const listRes = await fetch(`${baseUrl}/api/fighters`, {
        headers: { Authorization: `Bearer ${token1}` },
      });
      const list = (await listRes.json()) as { activeId: string; fighters: { id: string }[] };
      assert.equal(list.fighters.length, 3);

      const selRes = await fetch(`${baseUrl}/api/fighters/${created.id}/select`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token1}` },
      });
      assert.equal(selRes.status, 200);

      const active1 = await storage.loadActive("coder1");
      assert.equal(active1?.id, created.id);

      // coder2 roster must still have only its own 2 default fighters
      const list2 = await storage.listFighters("coder2");
      assert.equal(list2.fighters.length, 2);

      // Path traversal must fail
      assert.throws(() => storage.sanitizeId("../coder2"));
    });
  });
});
