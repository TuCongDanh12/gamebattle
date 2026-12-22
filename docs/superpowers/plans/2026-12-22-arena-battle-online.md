# Arena Battle Online Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the full **Arena Battle Online** 2D real-time programming-battle web game (`@arena/shared`, `@arena/server`, `@arena/client`) with JWT auth, 5-layer `worker_threads` + `vm.Context` sandboxing, 60Hz server-authoritative engine, Practice Dummy mode, PvP + Spectator Socket.IO orchestration, and React/Canvas/Monaco UI.

**Architecture:** npm-workspaces monorepo with strict TypeScript. All balance rules, hard caps, auto-cost formulas, static auditing, and protocol types live in `@arena/shared`. The server compiles fighter TS in RAM with `esbuild`, validates inside a `vm.Context` worker, runs 60Hz physics with 3-phase `HOOK_BATCH` worker execution bounded by a 5ms cumulative watchdog, and broadcasts `RenderState` at 30Hz while serving `client/dist`.

**Tech Stack:** TypeScript (`strict: true`), Node.js `v26.13.1`, npm `9.5.0`, Express, Socket.IO, `bcryptjs`, `jsonwebtoken`, `esbuild`, `worker_threads` + `node:vm`, Vite, React 19, HTML5 Canvas 2D, `@monaco-editor/react`, `tsx` + `node:test`.

**Spec:** [2026-12-22-arena-battle-online-design.md](../specs/2026-12-22-arena-battle-online-design.md)

## Global Constraints

- Target runtime: Windows, Node `v26.13.1`, npm `9.5.0`; NO native C++ addons (no `isolated-vm`).
- Arena dimensions: `1200 x 720` px; spawns: `coder1 (180, 360)`, `coder2 (1020, 360)`; fighter radius: `22px`.
- Four symmetric pillars: radius `45px` at `(420, 210)`, `(420, 510)`, `(780, 210)`, `(780, 510)`.
- Fixed simulation loop: `60Hz` (`dt = 1/60s`); state broadcast: `30Hz`; match duration: `180s`.
- Sudden Death: last `30s`, ring centered `(600, 360)` shrinks linearly `700px -> 120px`, `8 HP/s` directly to HP (ignores shield).
- Disconnect pause: max `15s` freeze before technical defeat (`reason: "DISCONNECT"`).
- Security: `GET /api/fighter/me` and `POST /api/fighter/save` derive identity strictly from JWT `req.user.userId`; Lobby and `match:start` never expose opponent source, skill names, or stats.
- UI language: Vietnamese (matching the spec); dark esports/IDE theme (`#0f172a` background).
- No Git repo is currently initialized in `e:\coder\GAMEbattle` (skip commit steps unless user requests `git init`).

## Review Focus

1. **Comment false positives & getter spoofing:** Code containing `// process` in a comment must pass `auditFighterSource`, whereas `get damage()` returning `10` then `999` or live `process.exit` must be rejected — tested in Task 1.
2. **Stun immunity must not block CPU Overload:** A fighter with active `stunImmunityTimer > 0` whose hook hangs `> 5ms` must still receive `2.0s` overload stun and have `castTimer` cancelled — tested in Task 5.
3. **Malformed `battle:input` payloads:** Sending `moveX: 99`, `aimX: NaN`, or `castSlot: 7` must be sanitized/clamped without producing `NaN` positions — tested in Task 5.
4. **Summon hit vs. fighter hit:** Hitting an enemy `SUMMON` must apply damage, `LIFESTEAL`, `KNOCKBACK`, and destroy at `0 HP`, without firing `onHit` or attaching marks — tested in Task 5.
5. **Duplicate tab mid-PvP vs. valid reconnect:** A second connection for `coder1` while already connected in PvP must be rejected without dropping the active socket; reconnecting after disconnect within `15s` must restore exact HP, cooldowns, positions, and timers — tested in Task 6.

---

## File Structure

- Root: `package.json`, `tsconfig.base.json`, `.env.example`, `.gitignore`
- `shared/`: `package.json`, `tsconfig.json`, `constants.ts`, `protocol.ts`, `sdk.ts`, `sdk.d.ts.txt`, `index.ts`, `test/sdk.test.ts`
- `server/`: `package.json`, `tsconfig.json`, `src/config.ts`, `src/index.ts`, `src/auth/{authRoutes.ts,authMiddleware.ts}`, `src/compiler/{fighterStorage.ts,sandboxWorker.ts,SandboxRunner.ts,FighterCompiler.ts}`, `src/engine/{types.ts,ArenaMap.ts,Physics.ts,CommandProcessor.ts,GameRoom.ts}`, `src/sockets/MatchManager.ts`, `storage/fighters/{coder1.ts,coder2.ts}`, `test/{auth.test.ts,sandbox.test.ts,engine-core.test.ts,game-room.test.ts,match-manager.test.ts}`
- `client/`: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/{main.tsx,App.tsx,styles.css}`, `src/services/{api.ts,socket.ts}`, `src/pages/{LoginPage.tsx,WorkshopLobby.tsx,BattleArena.tsx}`, `src/components/ResultModal.tsx`, `src/render/CanvasRenderer.ts`

---

### Task 1: Monorepo Scaffolding & `@arena/shared` (`constants`, `protocol`, `sdk`, `sdk.d.ts.txt`)

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.env.example`, `.gitignore`
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/constants.ts`, `shared/protocol.ts`, `shared/sdk.ts`, `shared/sdk.d.ts.txt`, `shared/index.ts`
- Test: `shared/test/sdk.test.ts`

**Interfaces:**
- Produces (from `@arena/shared`):
  - Constants: `ARENA_WIDTH = 1200`, `ARENA_HEIGHT = 720`, `TICK_RATE = 60`, `DT = 1/60`, `STATE_BROADCAST_HZ = 30`, `FIGHTER_RADIUS = 22`, `PILLARS`, `SPAWNS`, `MATCH_DURATION_SEC = 180`, `SUDDEN_DEATH_SEC = 30`, `SUDDEN_DEATH_START_RADIUS = 700`, `SUDDEN_DEATH_END_RADIUS = 120`, `SUDDEN_DEATH_DPS = 8`, `DISCONNECT_PAUSE_SEC = 15`, `HOOK_SOFT_MS = 2.0`, `HOOK_HARD_MS = 5.0`, `HOOK_CONSECUTIVE_LIMIT = 5`, `OVERLOAD_STUN_SEC = 2.0`, `STUN_IMMUNITY_SEC = 2.0`, `MAX_ENTITIES_PER_FIGHTER = 12`, `MAX_VFX = 30`, `AOE_MAX_CAST_RANGE = 420`, `TRAP_MAX_PLACE_RANGE = 120`, `TRAP_ARM_DELAY_SEC = 0.5`, `AOE_PULSE_INTERVAL_SEC = 0.25`.
  - SDK functions: `defineSkill(input: SkillInput): VerifiedSkill`, `defineFighter(input: FighterInput): VerifiedFighter`, `isVerifiedSkill(value: unknown): value is VerifiedSkill`, `isVerifiedFighter(value: unknown): value is VerifiedFighter`, `extractFighterSummary(fighter: VerifiedFighter): FighterCompiledSummary`, `auditFighterSource(code: string, allowedImport?: string): AuditResult`, `deepFreeze<T>(obj: T): T`.
  - Protocol types: `UserSlot = "coder1" | "coder2"`, `ViewerRole = "FIGHTER" | "SPECTATOR"`, `PlayerLobbyState`, `LobbyStatusPayload`, `BattleInputPayload`, `MatchStartPayload`, `RenderState`, `MatchPausedPayload`, `MatchEndPayload`, `FighterCompiledSummary`, `SkillSummary`, `PassiveSummary`, `SkillCommand`, `HookBatchRequest`, `HookBatchResponse`.
  - `SDK_DTS_TEXT: string` (or file read by server / imported raw in Vite via `shared/sdk.d.ts.txt`).

- [ ] **Step 1: Create root workspace configs (`package.json`, `tsconfig.base.json`, `.env.example`, `.gitignore`) and `shared/package.json`, `shared/tsconfig.json`**
  - Root scripts: `"dev"`, `"build"`, `"start"`, `"test": "tsx --test shared/test/*.test.ts server/test/*.test.ts"`.
  - Include `tsx` and `typescript` in root `devDependencies`; set `"workspaces": ["shared", "server", "client"]`.
  - In `shared/package.json`, export `main`/`types` pointing to `dist/index.js` and `dist/index.d.ts` (and keep TS source compatible with `tsx` via `"exports"` or `tsconfig` paths).
  - Run `npm install` after creating workspace `package.json` files? Create `server/package.json` and `client/package.json` stubs only in their tasks, OR create bare manifests now so one `npm install` resolves the workspace. Creating `shared/package.json`, `server/package.json`, `client/package.json` with their deps in Task 1 avoids repeated installs.

- [ ] **Step 2: Write failing tests in `shared/test/sdk.test.ts`**
  - Assert valid `defineSkill` for all 6 types (`PROJECTILE`, `AOE_ZONE`, `DASH`, `SHIELD`, `TRAP`, `SUMMON`) computes exact `powerScore`, `mana` in `[8, 65]`, `cooldown` in `[1.0, 12.0]`, and `castTime` per spec Section 4.3.
  - Assert hard cap violations throw descriptive errors (`damage: 999`, `iFrameDuration: 5`, `effects.length: 3`, duplicate effect types, `LIFESTEAL` on `SHIELD`, `BONUS_DAMAGE` passive with `PERIODIC` trigger, `PERIODIC` with `cooldown: 3`).
  - Assert `defineFighter` rejects total stats `> 100`, single stat `> 70`, non-integer stat, `< 4` skills, and unverified raw skill objects.
  - Assert anti-getter protection: object with `get damage() { return ++n > 1 ? 999 : 20; }` throws accessor error.
  - Assert `isVerifiedFighter` returns `false` for cloned/forged plain object literals.
  - Assert `auditFighterSource(code, "@arena/sdk")`:
    - Accepts valid code with `// process require eval` in a comment and `import { defineSkill, defineFighter } from "@arena/sdk"` + `export default`.
    - Rejects code > 32768 bytes, imports from `"fs"` or dynamic `import(...)`, `export ... from`, `process`, `require`, `window`, `globalThis`, `eval`, `Function`, `Proxy`, `Reflect`, `__proto__`, `prototype`, `setTimeout`, `setInterval`, `while (true)`, `for (;;)`, and missing `export default`.

- [ ] **Step 3: Run tests to confirm failure**
  - Run: `npx tsx --test shared/test/sdk.test.ts`
  - Expected: FAIL (modules not created yet).

- [ ] **Step 4: Implement `shared/constants.ts`, `shared/protocol.ts`, `shared/sdk.ts`, `shared/sdk.d.ts.txt`, and `shared/index.ts`**
  - Implement all exact hard caps, stat scaling (`maxHp = 100 + hp * 4`, `maxMana = 100`, `moveSpeed = 200 + speed * 2.2`, `manaRegen = 6 + manaRegen * 0.25`), auto-cost formulas, `WeakSet` verification, `snapshotPlainObject` rejecting accessor descriptors, `deepFreeze`, and comment-stripping lexer inside `auditFighterSource`.
  - Keep `shared/sdk.d.ts.txt` declaring `declare module "@arena/sdk" { ... }` with Vietnamese/English JSDoc for Monaco autocomplete.

- [ ] **Step 5: Run tests and shared build to verify PASS**
  - Run: `npx tsx --test shared/test/sdk.test.ts; npm run build -w @arena/shared`
  - Expected: All tests PASS and `shared/dist` compiles with zero TS errors.

---

### Task 2: Server Config, JWT Auth, Storage & Starter Fighters

**Files:**
- Create: `server/tsconfig.json`, `server/src/config.ts`, `server/src/auth/authRoutes.ts`, `server/src/auth/authMiddleware.ts`, `server/src/compiler/fighterStorage.ts`
- Create: `server/storage/fighters/coder1.ts`, `server/storage/fighters/coder2.ts`
- Test: `server/test/auth.test.ts`

**Interfaces:**
- Consumes: `UserSlot`, `ViewerRole`, `FighterCompiledSummary` from `@arena/shared`.
- Produces:
  - `loadConfig(): ServerConfig` (loads `.env` manually via `fs` or `dotenv`, hashes `CODER1_PASS` and `CODER2_PASS` with `bcryptjs`, warns if defaults used).
  - `createAuthRouter(config: ServerConfig): Router` (`POST /api/auth/login`).
  - `requireFighterAuth(config: ServerConfig): RequestHandler` (sets `req.user = { userId: UserSlot, role: "FIGHTER" }`).
  - `FighterStorage` class: `loadSource(slot: UserSlot): Promise<{ code: string; lastSavedAt: string | null }>`, `saveSource(slot: UserSlot, code: string): Promise<string>`, `getTemplate(slot: UserSlot): string`.
  - Starter fighters `coder1.ts` (Mage/Kiter: `PROJECTILE` with `onProjectileTick` steer+split, `AOE_ZONE`, `DASH`, `SHIELD`, `PERIODIC` mana passive) and `coder2.ts` (Assassin/Bruiser: `PROJECTILE` applying mark, `DASH` consuming mark, `TRAP` stun, `SUMMON`, `ON_SKILL_CAST` bonus damage passive) — both MUST pass `auditFighterSource` and `defineFighter`.

- [ ] **Step 1: Write failing tests in `server/test/auth.test.ts`**
  - Spin up a minimal Express app using `createAuthRouter` and `requireFighterAuth` + fighter routes stub on ephemeral port `0`.
  - Verify `POST /api/auth/login` with valid `coder1` returns `200 { token, userId: "coder1", role: "FIGHTER" }`; wrong password returns `401`.
  - Verify `GET /api/fighter/me` without Bearer token returns `401`; with forged/invalid JWT returns `401`.
  - Verify `GET /api/fighter/me?userId=coder2` and `POST /api/fighter/save` with body `{ userId: "coder2", code: "..." }` while authenticated as `coder1` only affect `coder1` storage, leaving `coder2` untouched (use a temp directory for storage in tests!).

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx tsx --test server/test/auth.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `config.ts`, `authRoutes.ts`, `authMiddleware.ts`, `fighterStorage.ts`, and starter `coder1.ts`/`coder2.ts`**
  - Keep `fighterStorage.ts` reading/writing only inside the configured `fightersDir` with strict `slot === "coder1" || slot === "coder2"` guard (no path traversal possible).

- [ ] **Step 4: Run test to verify PASS**
  - Run: `npx tsx --test server/test/auth.test.ts`
  - Expected: PASS.

---

### Task 3: `FighterCompiler` (`esbuild` + `auditFighterSource`) & `SandboxRunner` (`worker_threads` + `vm.Context`)

**Files:**
- Create: `server/src/compiler/sandboxWorker.ts`, `server/src/compiler/SandboxRunner.ts`, `server/src/compiler/FighterCompiler.ts`
- Test: `server/test/sandbox.test.ts`

**Interfaces:**
- Consumes: `auditFighterSource`, `defineSkill`, `defineFighter`, `isVerifiedFighter`, `extractFighterSummary`, `deepFreeze`, `HOOK_HARD_MS`, `FighterCompiledSummary`, `HookBatchRequest`, `HookBatchResponse` from `@arena/shared`.
- Produces:
  - `FighterCompiler`: `compile(code: string): Promise<CompileResult>` where `CompileResult = { ok: true; compiledJs: string; summary: FighterCompiledSummary } | { ok: false; errors: string[] }`.
  - `SandboxRunner`: constructor `(compiledJs: string, timeoutMs?: number)`, `init(): Promise<{ ok: true; summary: FighterCompiledSummary } | { ok: false; errors: string[] }>`, `runHookBatch(req: HookBatchRequest, deadlineMs: number): Promise<BatchExecResult>` where `BatchExecResult = { timedOut: boolean; runtimeError?: string; totalDurationMs: number; results: HookBatchResponse["results"] }`, `respawn(): void`, `isReady(): boolean`, `dispose(): Promise<void>`.

- [ ] **Step 1: Write failing tests in `server/test/sandbox.test.ts`**
  - Compile starter `coder1.ts` and `coder2.ts` -> both `{ ok: true }` with valid summaries and expected `hasOnCast`/`hasOnProjectileTick`/`hasOnHit` flags.
  - Reject source containing `require("fs")`, `process.exit(1)`, `while (true) {}`, or `get damage()` accessor.
  - Run a fighter with `for (let i = 0; i < 1e9; i++) {}` inside `onCast`:
    - Compile succeeds (passes static audit).
    - `SandboxRunner.runHookBatch(req, HOOK_HARD_MS)` finishes in `< 200ms` with `timedOut: true`, terminates the hung worker, and after `respawn()` normal hooks work again.
  - Run a fighter throwing `new Error("boom")` in `onHit`: returns `runtimeError` without crashing host process.
  - Verify `ctx.snapshot` mutation inside a hook fails/is ignored because it is `deepFreeze`d.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx tsx --test server/test/sandbox.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `sandboxWorker.ts`, `SandboxRunner.ts`, and `FighterCompiler.ts`**
  - **Worker resolution:** Support running under both `tsx` (dev/tests) and compiled `dist/*.js` (prod) cleanly: detect whether current file is `.ts` (`import.meta.url.endsWith('.ts')`) and pass `execArgv: ['--import', 'tsx']` only when loading `.ts` worker; in prod load `sandboxWorker.js` directly with zero extra flags.
  - Inside `sandboxWorker.ts`:
    - Construct a null-prototype `vm.createContext(Object.create(null))` exposing ONLY `defineSkill`, `defineFighter`, `Math` (safe frozen copy), and `module`/`exports` scaffolding for CommonJS output from `esbuild`.
    - Validate `isVerifiedFighter(module.exports.default)` on the worker's trusted scope.
    - Keep hook references in worker closure; never send functions across IPC.
    - On `HOOK_BATCH`, invoke each hook with `vm.runInContext` (or wrapper call timed + guarded with `timeout`), collecting commands into a fresh array per hook.

- [ ] **Step 4: Run test to verify PASS**
  - Run: `npx tsx --test server/test/sandbox.test.ts`
  - Expected: PASS.

---

### Task 4: Arena Map, Physics & `CommandProcessor`

**Files:**
- Create: `server/src/engine/types.ts`, `server/src/engine/ArenaMap.ts`, `server/src/engine/Physics.ts`, `server/src/engine/CommandProcessor.ts`
- Test: `server/test/engine-core.test.ts`

**Interfaces:**
- Consumes: `@arena/shared` constants & `SkillCommand`, `SkillHookType`, `FighterCompiledSummary`.
- Produces:
  - `ArenaMap`: `clampToArena(x, y, r)`, `resolvePillarCollision(x, y, r)`, `isOutOfBounds(x, y, r)`, `hitsPillar(x, y, r)`, `clampDistance(ox, oy, tx, ty, maxDist)`.
  - `Physics`: `moveFighter(f, moveX, moveY, dt)`, `applyKnockbackOrPull(f, vx, vy, dt)`, `circlesOverlap(ax, ay, ar, bx, by, br)`.
  - `CommandProcessor`: `applyCommands(roomState, owner, context, commands)` returning `{ bonusDamage: number }` and strictly enforcing every spec cap:
    - `steerTowards` / `steerAngle`: only in `onProjectileTick`, clamped `±0.12 rad`.
    - `split(2 | 3)`: only in `onProjectileTick`, `splitCount === 0`, total owner entities `< 12`; splits at `[-25°, +25°]` or `[-30°, 0°, +30°]`; equal damage share, `radius = max(4, r * 0.75)`, `splitCount = 1`, `hasHooks = false`, removes parent.
    - `addMark(tag, durationSec)`: only in `onHit` vs enemy fighter, max `5` stacks, duration `[0.2, 4.0]`.
    - `consumeMark(tag, effect)`: only in `onHit` vs enemy fighter; `BONUS_DAMAGE` (`n * 5`, cap `25`), `PULL` (`n * 40`, cap `160px`, respects walls/pillars), `REDUCE_CD` (`n * 0.4`, cap `1.6s`).
    - `reduceCooldown(slot, sec)`: only in `onCast` / `onHit`, clamped `[0, 1.5]`, once per `castId`.
    - `spawnVfx(...)`: radius `[5, 120]`, duration `[0.05, 1.0]`, max `30` VFX.

- [ ] **Step 1: Write failing tests in `server/test/engine-core.test.ts`**
  - Pillar collision pushes fighter smoothly out of `(420, 210)` (`r=45 + 22 = 67`).
  - `hitsPillar` detects normal projectile impact; `wallPass` still destroyed at arena bounds.
  - `CommandProcessor`:
    - `steerAngle(10)` clamps rotation to `0.12 rad`; ignored in `onCast`.
    - `split(3)` creates 3 projectiles with `damage / 3`, `radius * 0.75`, `splitCount === 1`, `hasHooks === false`, removes parent; second split attempt is ignored; blocked when owner already has 12 entities.
    - `addMark("burn", 99)` capped at `4.0s` duration and `5` stacks; ignored in `onCast` or on summon target.
    - `consumeMark("burn", "BONUS_DAMAGE")` with 5 stacks returns `bonusDamage = 25` and clears stacks; `PULL` respects pillars; `REDUCE_CD` caps at `1.6s`.
    - `reduceCooldown(0, 10)` clamps to `1.5s` and only applies once per `castId`.
    - `spawnVfx` never exceeds `30` entries and clamps radius to `[5, 120]`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx tsx --test server/test/engine-core.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `types.ts`, `ArenaMap.ts`, `Physics.ts`, and `CommandProcessor.ts`**

- [ ] **Step 4: Run test to verify PASS**
  - Run: `npx tsx --test server/test/engine-core.test.ts`
  - Expected: PASS.

---

### Task 5: `GameRoom` 60Hz Simulation Engine (PvP & Practice Dummy)

**Files:**
- Create: `server/src/engine/GameRoom.ts`
- Test: `server/test/game-room.test.ts`

**Interfaces:**
- Consumes: `SandboxRunner`, `ArenaMap`, `Physics`, `CommandProcessor`, `@arena/shared` constants & protocol types.
- Produces:
  - `GameRoom` class:
    - Constructor options: `{ matchId, mode: "PVP" | "PRACTICE", fighters, runners, onState, onEnd, dummyMoving? }`
    - `startLoop()`, `stopLoop()`, `stepTick(dt?): Promise<void>` (public for deterministic unit tests without waiting on real-time intervals!)
    - `setInput(slot: UserSlot, input: BattleInputPayload): void` (sanitizes `moveX/Y`, `aimX/Y`, `castSlot`)
    - `setDummyMoving(moving: boolean): void`
    - `pause(reasonUser: UserSlot): void`, `resume(): void`, `forceEnd(winner, reason): void`
    - `getRenderState(): RenderState`, `getMatchStats()`

- [ ] **Step 1: Write failing tests in `server/test/game-room.test.ts`**
  - Verify all 6 skills execute properly via `stepTick`: `PROJECTILE` (including `homing` & `piercing`), `AOE_ZONE` (burst vs `0.25s` pulse sum == `damage`, stun/`onHit` once per target), `DASH` (i-frame + single contact damage + stops at pillar), `SHIELD` (absorbs damage, expires remaining shield only), `TRAP` (0.5s arming, `maxActive` evicts oldest, detonates on entry), `SUMMON` (moves to enemy, melees every 1s at `< 36px`, evicts oldest).
  - Verify `STUN` grants `2.0s` `stunImmunityTimer` on expiry; **CPU Overload** (`> 5ms` timeout OR `> 2.0ms` for 5 consecutive ticks) STILL applies `2.0s` overload stun even while `stunImmunityTimer > 0` and cancels active `castTimer`. *(Review Focus #2)*
  - Verify malformed `battle:input` (`moveX: 99`, `aimX: NaN`, `castSlot: 7`) never produces `NaN` or illegal cast. *(Review Focus #3)*
  - Verify hitting an enemy `SUMMON` deals damage/lifesteal/knockback and removes summon at `0 HP`, without firing `onHit` or adding marks to the enemy fighter. *(Review Focus #4)*
  - Verify `ON_LOW_HP` passive triggers below `35%`, does not re-trigger while staying at `30%`, and re-arms after healing above `40%`; `ON_SKILL_CAST` + `BONUS_DAMAGE` grants `4.0s` empower buff consumed on next hit.
  - Verify Sudden Death (last `30s`) shrinks ring `700 -> 120` and deals `8 HP/s` directly to HP ignoring active shield.
  - Verify `PRACTICE` Dummy respawns at full HP after `3s` when knocked out, and `PvP` ends cleanly on `KO`, `TIMEOUT` (`% HP`), and simultaneous `DRAW`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx tsx --test server/test/game-room.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `server/src/engine/GameRoom.ts`**
  - Use the exact 3-phase tick pipeline from Spec Section 5.2 (Phase A: `onCast`/`onProjectileTick` batch; Phase B: physics & collisions; Phase C: `onHit` batch sharing remaining `5ms` tick budget), guarded by `isTicking`.
  - Track `stats`: `damageDealt`, `damageBlocked`, `hitsLanded`, `cpuOverloads`, `hookTicks`, `totalHookMs` (`avgHookMs = hookTicks ? totalHookMs / hookTicks : 0`).
  - Track `paused` flag so `stepTick` is a no-op while disconnected.

- [ ] **Step 4: Run test to verify PASS**
  - Run: `npx tsx --test server/test/game-room.test.ts`
  - Expected: PASS.

---

### Task 6: `MatchManager` (Socket.IO) & Server Entrypoint (`server/src/index.ts`)

**Files:**
- Create: `server/src/sockets/MatchManager.ts`, `server/src/index.ts`
- Test: `server/test/match-manager.test.ts`

**Interfaces:**
- Consumes: `loadConfig`, `createAuthRouter`, `requireFighterAuth`, `FighterStorage`, `FighterCompiler`, `SandboxRunner`, `GameRoom`, `@arena/shared` protocol.
- Produces:
  - `MatchManager`: attaches to Socket.IO `Server`, handles JWT/spectator handshake auth, exclusive `activeSockets`, `lobby:setReady`, `practice:start`/`practice:toggleDummy`/`practice:stop`, `battle:input`, `battle:rematch`, `battle:leaveResult`, `ping:check`, `countdown 3-2-1`, `disconnect` pause (`15s`), reconnect, and `match:end` with full loadouts.
  - `createAppServer(options)` exported from `server/src/index.ts` (for clean integration testing and prod startup).

- [ ] **Step 1: Write failing tests in `server/test/match-manager.test.ts`**
  - Use `socket.io-client` against `createAppServer` on port `0` with temp fighters dir:
    - Verify `coder1` and `coder2` connect; `lobby:status` exposes only `online`, `hasValidFighter`, `isReady` — never code, skill names, or stats.
    - Verify login from a second socket in Lobby kicks the first (`session:kicked`) and transfers session.
    - Verify both Ready triggers `match:countdown` (with short configurable countdown in tests) -> `match:start` (only own skills exposed, spectator sees only names/colors) -> `match:state`.
    - Verify a duplicate `coder1` socket during active PvP is rejected without disconnecting the active socket. *(Review Focus #5)*
    - Verify disconnecting `coder1` mid-match emits `match:paused`; reconnecting before timeout resumes the same `matchId` with intact state; exceeding timeout (shortened in test options) ends match with `winner: "coder2"`, `reason: "DISCONNECT"`. *(Review Focus #5)*
    - Verify `practice:start` runs isolated room without altering `lobby:status` ready of the other player.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx tsx --test server/test/match-manager.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `MatchManager.ts` and `server/src/index.ts`**
  - Express serves:
    - `POST /api/auth/login`
    - `GET /api/fighter/me` (JWT protected)
    - `POST /api/fighter/save` (JWT protected -> `FighterCompiler.compile` -> save file & update memory cache + notify `MatchManager` of validity)
    - `GET /api/fighter/template` (optional helper returning starter template for "Tải mẫu chuẩn" button)
    - Static `client/dist` + SPA fallback.
  - Listen on `config.host` (`0.0.0.0`) and `config.port` (`3000`). On startup, pre-compile saved `coder1.ts` and `coder2.ts` so both accounts begin valid immediately.

- [ ] **Step 4: Run test to verify PASS**
  - Run: `npx tsx --test server/test/match-manager.test.ts`
  - Expected: PASS.

---

### Task 7: Client Foundations, `LoginPage` & `WorkshopLobby` (Monaco + `sdk.d.ts.txt`)

**Files:**
- Create: `client/tsconfig.json`, `client/vite.config.ts`, `client/index.html`, `client/src/styles.css`, `client/src/main.tsx`, `client/src/services/api.ts`, `client/src/services/socket.ts`, `client/src/pages/LoginPage.tsx`, `client/src/pages/WorkshopLobby.tsx`, `client/src/App.tsx` (BattleArena/ResultModal wired as placeholder until Task 8)

**Interfaces:**
- Consumes: `@arena/shared` types + `shared/sdk.d.ts.txt?raw`; REST endpoints & Socket.IO events from Task 6.
- Produces: Polished Vietnamese UI for Login (coder1/coder2 quick selector + password + Spectator button) and WorkshopLobby (70% Monaco Editor with `@arena/sdk` autocomplete, Reset Template, Import `.ts`, Export `.ts`, Console panel; 30% Verify & Save, computed stats + 4 skills + passive cards, Practice Dummy launch, Opponent status card, Ready lock toggle).

- [ ] **Step 1: Configure Vite (`client/vite.config.ts` with `/api` & `/socket.io` proxy to `localhost:3000`), `client/tsconfig.json`, `client/index.html`, and `client/src/styles.css`**
- [ ] **Step 2: Implement `services/api.ts`, `services/socket.ts`, `pages/LoginPage.tsx`, `pages/WorkshopLobby.tsx`, and initial `App.tsx`**
  - In `WorkshopLobby.tsx`, register `sdk.d.ts.txt` via `monaco.languages.typescript.typescriptDefaults.addExtraLib(sdkDts, "file:///node_modules/@types/@arena/sdk/index.d.ts")` and configure `moduleResolution: NodeJs`, `strict: true` so `import { defineSkill, defineFighter } from "@arena/sdk"` gets full IntelliSense with zero red squiggles!
  - Set Monaco `readOnly: isReady`.
  - Allow Spectator to bypass Workshop straight into a clean "Đang chờ trận đấu..." view (or BattleArena when live).
- [ ] **Step 3: Build client to verify zero TS or Vite bundling errors**
  - Run: `npm run build -w @arena/client`
  - Expected: PASS with `client/dist` created.

---

### Task 8: `CanvasRenderer` (60 FPS Interpolation), `BattleArena`, `ResultModal` & End-to-End Verification

**Files:**
- Create: `client/src/render/CanvasRenderer.ts`, `client/src/pages/BattleArena.tsx`, `client/src/components/ResultModal.tsx`
- Modify: `client/src/App.tsx`

**Interfaces:**
- Consumes: `RenderState`, `MatchStartPayload`, `MatchEndPayload`, `BattleInputPayload`, `@arena/shared` constants.
- Produces:
  - `CanvasRenderer`: keeps ring buffer of last 2 `RenderState` snapshots, renders interpolated 60 FPS arena (`1200x720`), grid floor, 4 pillars, shrinking Sudden Death ring, fighters with aim line & crosshair, dash afterimages & i-frame glow, shield aura, projectiles with trails, AoE telegraph ring + fill progress, traps (`1.0` owner / `0.22` enemy / `0.55` spectator), polygon summons with mini HP bar, VFX, and overhead HUD (name, cast bar, `STUN`, `MIỄN CHOÁNG`, `SLOW`, `QUÁ TẢI CPU`, mark stacks).
  - `BattleArena`: WASD + Mouse 360°, LMB (0), RMB (1 with `preventDefault`), `Q` (2), `E`/`Space` (3); sends `battle:input` at ~60Hz (on change + keepalive); HUD top bars + timer + Ping ms; HUD bottom 4 skill slots + passive icon; Practice controls (toggle Dummy moving, exit to Workshop); Countdown & Disconnect Pause overlays.
  - `ResultModal`: winner/reason/duration, full unlocked side-by-side stat/skill/passive comparison, match stats (damage dealt, blocked, hits, CPU overloads, avg hook ms), Rematch toggle & Return to Workshop buttons.

- [ ] **Step 1: Implement `CanvasRenderer.ts`, `BattleArena.tsx`, `ResultModal.tsx`, and wire them into `App.tsx`**
- [ ] **Step 2: Run full monorepo build and automated test suite**
  - Run: `npm run build; npm test`
  - Expected: `@arena/shared`, `@arena/server`, `@arena/client` all build cleanly and every test suite passes.
- [ ] **Step 3: Live smoke test on built production server**
  - Start `node server/dist/index.js`, confirm HTTP `200` on `/`, check `/api/auth/login`, `/api/fighter/me`, and inspect with the browser subagent on `http://localhost:3000` (login -> WorkshopLobby -> Practice mode with Dummy -> render check), then stop the temporary server cleanly.

---

## Self-Review Check

- **Spec coverage:** Auth & JWT (T2), 5-layer Sandbox & Watchdog (T3), `shared/sdk.ts` & `sdk.d.ts.txt` (T1), Arena/Physics/CommandProcessor (T4), 60Hz Engine with 6 skills/4 effects/5 passives/Sudden Death/Practice (T5), MatchManager Exclusive Socket/Ready/Countdown/Reconnect/Spectator (T6), Login/WorkshopLobby/Monaco (T7), BattleArena/CanvasRenderer/ResultModal/QA smoke (T8). All spec sections covered.
- **Step clarity:** Every task specifies exact files, interfaces, test assertions, and verification commands.
- **Review Focus coverage:** All 5 edge cases map directly to unit/integration tests in Tasks 1, 5, and 6.
