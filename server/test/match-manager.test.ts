import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket } from "socket.io-client";
import type {
  LobbyStatusPayload,
  MatchEndPayload,
  MatchPausedPayload,
  MatchStartPayload,
  RenderState,
} from "@arena/shared";
import { createAppServer } from "../src/index.js";

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

async function login(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token: string };
  return data.token;
}

describe("MatchManager & Express Integration", () => {
  it("handles lobby secrecy, exclusive sockets, countdown, practice, pause/reconnect, and disconnect win", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "arena-mm-test-"));
    const appBundle = await createAppServer({
      envOverride: {
        PORT: "0",
        HOST: "127.0.0.1",
        JWT_SECRET: "mm-test-secret",
        CODER1_PASS: "p1",
        CODER2_PASS: "p2",
      },
      fightersDirOverride: tmpDir,
      countdownSecOverride: 1,
      disconnectPauseSecOverride: 1,
      serveClientDist: false,
    });

    await new Promise<void>((resolve) =>
      appBundle.httpServer.listen(0, "127.0.0.1", resolve),
    );
    const { port } = appBundle.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const sockets: Socket[] = [];

    try {
      const t1 = await login(baseUrl, "coder1", "p1");
      const t2 = await login(baseUrl, "coder2", "p2");

      const c1 = ioClient(baseUrl, { auth: { token: t1 }, transports: ["websocket"] });
      sockets.push(c1);
      const status1 = await waitForEvent<LobbyStatusPayload>(c1, "lobby:status");
      assert.equal(status1.coder1.online, true);
      assert.equal(status1.coder1.hasValidFighter, true);
      // Must NOT leak code or skill names in lobby status
      assert.equal("code" in status1.coder2, false);
      assert.equal("skills" in status1.coder2, false);

      // POST /api/fighters with invalid code must return 400 and NOT persist
      const badCreate = await fetch(`${baseUrl}/api/fighters`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t1}` },
        body: JSON.stringify({ displayName: "Evil", code: `import fs from "fs"; export default {};` }),
      });
      assert.equal(badCreate.status, 400);
      const listAfterBad = (await (
        await fetch(`${baseUrl}/api/fighters`, { headers: { Authorization: `Bearer ${t1}` } })
      ).json()) as { fighters: { id: string }[] };
      assert.equal(listAfterBad.fighters.length, 4);

      // Duplicate login in Lobby kicks old socket
      const kickedP = waitForEvent<{ reason: string }>(c1, "session:kicked");
      const c1b = ioClient(baseUrl, { auth: { token: t1 }, transports: ["websocket"] });
      sockets.push(c1b);
      const kicked = await kickedP;
      assert.ok(kicked.reason.length > 0);

      const c2 = ioClient(baseUrl, { auth: { token: t2 }, transports: ["websocket"] });
      sockets.push(c2);
      const spec = ioClient(baseUrl, { auth: { spectator: true }, transports: ["websocket"] });
      sockets.push(spec);
      await waitForEvent(c2, "lobby:status");

      // Practice mode starts isolated without affecting lobby readiness
      const pracStartP = waitForEvent<MatchStartPayload>(c1b, "match:start");
      c1b.emit("practice:start", { dummyMoving: false });
      const pracStart = await pracStartP;
      assert.equal(pracStart.mode, "PRACTICE");
      c1b.emit("practice:stop", {});

      // Both ready -> countdown -> start PvP
      const start1P = waitForEvent<MatchStartPayload>(c1b, "match:start", 5000);
      const start2P = waitForEvent<MatchStartPayload>(c2, "match:start", 5000);
      const startSpecP = waitForEvent<MatchStartPayload>(spec, "match:start", 5000);
      c1b.emit("lobby:setReady", { ready: true });
      c2.emit("lobby:setReady", { ready: true });

      const [s1, s2, sSpec] = await Promise.all([start1P, start2P, startSpecP]);
      assert.equal(s1.mode, "PVP");
      assert.equal(s1.mySlot, "coder1");
      assert.ok(s1.selfMeta?.skills.length === 4);
      assert.equal("skills" in s1.fighters.coder2, false);
      assert.equal(s2.mySlot, "coder2");
      assert.equal(sSpec.mySlot, "SPECTATOR");
      assert.equal(sSpec.selfMeta, null);

      // Receive at least one state frame
      const frame = await waitForEvent<RenderState>(c1b, "match:state", 3000);
      assert.equal(frame.mode, "PVP");

      // Duplicate coder1 socket DURING active PvP must be rejected without kicking c1b
      const dupC1 = ioClient(baseUrl, { auth: { token: t1 }, transports: ["websocket"], reconnection: false });
      sockets.push(dupC1);
      const dupErr = await new Promise<Error>((resolve) => {
        dupC1.once("connect_error", (err) => resolve(err));
      });
      assert.match(dupErr.message, /trận đấu|phiên|kết nối/i);
      assert.equal(c1b.connected, true);

      // Disconnect coder1 -> match pauses -> reconnect within timeout resumes
      const pausedP = waitForEvent<MatchPausedPayload>(c2, "match:paused", 3000);
      c1b.disconnect();
      const paused = await pausedP;
      assert.equal(paused.disconnectedUser, "coder1");

      const c1Re = ioClient(baseUrl, { auth: { token: t1 }, transports: ["websocket"] });
      sockets.push(c1Re);
      const reStart = await waitForEvent<MatchStartPayload>(c1Re, "match:start", 3000);
      assert.equal(reStart.matchId, s1.matchId);

      // Disconnect coder1 again and let 1s pause expire -> coder2 wins by DISCONNECT
      const endP = waitForEvent<MatchEndPayload>(c2, "match:end", 4000);
      c1Re.disconnect();
      const end = await endP;
      assert.equal(end.winner, "coder2");
      assert.equal(end.reason, "DISCONNECT");
      assert.equal(end.fullLoadouts.coder1.skills.length, 4);
      assert.equal(end.fullLoadouts.coder2.skills.length, 4);
    } finally {
      for (const s of sockets) s.disconnect();
      await appBundle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
