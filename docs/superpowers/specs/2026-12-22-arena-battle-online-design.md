# Thiết kế Hệ thống: Arena Battle Online

> **Trạng thái:** Bản nháp chờ duyệt (được xây dựng từ [gemini.md](../../../gemini.md))  
> **Ngày:** 2026-12-22  
> **Phạm vi:** Toàn bộ dự án (Monorepo `shared` + `server` + `client`, xác thực JWT, Sandbox `worker_threads` + `vm.Context`, Engine 60Hz, Đấu tập hình nộm, Đấu trường PvP 2 máy + Khán giả, và bộ kiểm thử tự động).

---

## 1. Mục tiêu & Nguyên tắc thiết kế

### Mục tiêu
Xây dựng **Arena Battle Online** — web game đối kháng 2D góc nhìn từ trên xuống chạy ở 60 FPS qua mạng LAN hoặc Internet dành cho **2 lập trình viên (`coder1` và `coder2`)** trên 2 máy tính riêng biệt (cộng tùy chọn **Khán giả** ở màn hình thứ 3).

Trải nghiệm gồm 2 giai đoạn ngay trên trình duyệt:
1. **Xưởng Code (`WorkshopLobby`):** Mỗi coder viết mã TypeScript trong Monaco Editor (có gợi ý cú pháp đầy đủ từ `shared/sdk.d.ts.txt`) để phân bổ 100 điểm chỉ số, lắp ghép 4 kỹ năng chủ động, 1 nội tại và lập trình hành vi bằng `SkillHooks`. Hai bên **hoàn toàn không thấy code, tên chiêu hay chỉ số của nhau** trước khi kết thúc trận.
2. **Đấu trường thời gian thực (`BattleArena`):** Khi cả 2 khóa bài và Ready, server kéo vào đấu trường `1200×720`, điều khiển bằng **WASD + chuột 360°**, chạy vòng lặp vật lý cố định **60Hz** trên server.

### Ngoài phạm vi (Non-Goals)
- Không dựng hệ thống đăng ký tài khoản động, database nặng (SQL/NoSQL), xếp hạng ELO hay nhiều phòng PvP song song (chỉ 1 trận PvP chính `coder1` vs `coder2` + mỗi coder mở được 1 phòng tập riêng).
- Không dùng native C++ addon (`isolated-vm`) để tránh lỗi biên dịch trên Windows / Node `v26.13.1`.
- Không cho phép code của coder truy cập mạng, filesystem, timer bất đồng bộ hoặc sửa trực tiếp state trận đấu.

### Ràng buộc & Chống gian lận (Anti-Goals)
- **Server-Authoritative:** Mọi vật lý, máu, Mana, hồi chiêu, va chạm, vùng bo và Hook đều chạy trên Server. Client chỉ gửi phím/chuột và nội suy vẽ lại `RenderState`.
- **Cân bằng tự động:** Coder không tự điền `mana`, `cooldown`, `castTime`. `shared/sdk.ts` tính toán cố định theo sức mạnh chiêu.
- **Không sập/treo Server:** Mọi Hook bị kẹp timeout cứng **5ms** trong `worker_threads` và có **CPU Watchdog** phạt choáng 2.0s.
- **Môi trường đích:** Windows / Node `v26.13.1` / npm `9.5.0` chạy qua mạng LAN (`0.0.0.0:3000`) hoặc deploy 1 service lên Render/Railway/Fly.io/VPS Docker.

---

## 2. Phương án kiến trúc (Approaches)

Điểm kiến trúc có đánh đổi lớn nhất là **cách cô lập và thực thi mã nguồn nhân vật ở tần số 60Hz trên Node v26 / Windows**:

| Phương án | Mô tả | Đánh đổi |
|---|---|---|
| **A. Persistent `worker_threads` + `vm.Context` + `esbuild` *(Đã chọn)*** | Mỗi fighter (và mỗi phòng tập) có 1 Worker riêng giữ ngữ cảnh `vm.Context` trống (chỉ nạp `defineSkill`, `defineFighter`, `Math`). Giao tiếp hook qua IPC theo từng tick với watchdog `5ms` — quá hạn thì `worker.terminate()`, phạt **Quá tải CPU** 2.0s và respawn worker sạch. | Không cần native C++, chạy ngay trên Windows/Node 26, cô lập CPU thật khỏi main thread. Đánh đổi: độ trễ IPC nhẹ (~0.1–0.4ms/tick) và cần kết hợp chặt với `auditFighterSource` + `deepFreeze`. |
| **B. `isolated-vm`** | Dùng V8 isolate độc lập với giới hạn RAM cứng. | Là native C++ addon, rủi ro cao lỗi build trên Windows và Node `v26.13.1` nếu thiếu Visual Studio Build Tools. |
| **C. `vm.Context` trên main thread** | Nhanh nhất, không tốn IPC. | Hook chạy lâu chặn luôn vòng lặp 60Hz của phòng đấu trong thời gian timeout, cô lập kém hơn. |

**Lý do chọn Phương án A:** Đáp ứng đầy đủ 5 lớp chống gian lận trong đặc tả, độ trễ thấp cho 60Hz, không phụ thuộc trình biên dịch C++ và dễ vận hành trên máy cá nhân 2 người chơi.

---

## 3. Cấu trúc Monorepo & Công nghệ

Sử dụng **npm workspaces** (`shared`, `server`, `client`), TypeScript `"strict": true`:

```text
e:\coder\GAMEbattle\
├── package.json                    # workspaces + scripts: dev, build, start, test
├── tsconfig.base.json              # Cấu hình strict chung
├── .env.example                    # PORT, HOST, JWT_SECRET, CODER1_PASS, CODER2_PASS
├── shared/
│   ├── package.json                # @arena/shared
│   ├── sdk.ts                      # Luật cân bằng, Hard Caps, auto-cost, auditFighterSource, types
│   ├── sdk.d.ts.txt                # Khai báo kiểu nạp vào Monaco Editor (addExtraLib)
│   ├── protocol.ts                 # Kiểu REST API, Socket.IO events, RenderState
│   └── constants.ts                # Kích thước sân, cột, bán kính, Sudden Death, phím mặc định
├── server/
│   ├── package.json                # @arena/server
│   └── src/
│       ├── index.ts                # Express + Socket.IO + phục vụ static client/dist
│       ├── config.ts               # Đọc .env, hash mật khẩu coder1/coder2 bằng bcryptjs
│       ├── auth/
│       │   ├── authRoutes.ts       # POST /api/auth/login
│       │   └── authMiddleware.ts   # Verify Bearer JWT, gắn req.user
│       ├── compiler/
│       │   ├── FighterCompiler.ts  # auditFighterSource -> esbuild -> validate qua Sandbox
│       │   ├── SandboxRunner.ts    # Quản lý persistent Worker, timeout 50ms nạp / 5ms hook, respawn
│       │   ├── sandboxWorker.ts    # Chạy bên trong worker_threads: vm.Context + hook buffer
│       │   └── fighterStorage.ts   # Đọc/ghi coder1.ts & coder2.ts trong server/storage/fighters/
│       ├── engine/
│       │   ├── types.ts            # Fighter, Projectile, AoeZone, Trap, Summon, Vfx, Mark, MatchStats
│       │   ├── ArenaMap.ts         # 1200x720 + 4 cột đối xứng + kiểm tra line-of-sight/bounds
│       │   ├── Physics.ts          # Di chuyển, va chạm tròn-tường, tròn-cột, tròn-tròn, đẩy lùi
│       │   ├── CommandProcessor.ts # Áp dụng & kẹp trần SkillCommand[] từ hook
│       │   └── GameRoom.ts         # Vòng lặp 60Hz cho cả PVP và PRACTICE (Dummy AI)
│       └── sockets/
│           └── MatchManager.ts     # Quản lý socket độc quyền, Lobby, Ready, Countdown, Reconnect 15s, Rematch
│   └── storage/
│       └── fighters/
│           ├── coder1.ts           # Mẫu chuẩn Pháp sư kiểm soát (Projectile split/homing + AoE + Dash + Shield)
│           └── coder2.ts           # Mẫu chuẩn Sát thủ dấu ấn (Mark combo + Trap + Summon + Dash)
└── client/
    ├── package.json                # @arena/client
    ├── index.html
    └── src/
        ├── App.tsx                 # Điều phối Login -> WorkshopLobby -> BattleArena -> ResultModal
        ├── services/
        │   ├── api.ts              # Fetch wrapper gắn Bearer JWT
        │   └── socket.ts           # Socket.IO client gắn auth token / spectator
        ├── pages/
        │   ├── LoginPage.tsx
        │   ├── WorkshopLobby.tsx
        │   └── BattleArena.tsx
        ├── components/
        │   └── ResultModal.tsx
        └── render/
            └── CanvasRenderer.ts   # Vẽ 1200x720, nội suy lerp 2 gói state, tâm ngắm, VFX, HUD thế giới
```

> **Quyết định của người thiết kế (Your Call — có thể chỉnh sau):** Vì workspace chưa có sẵn `shared/sdk.ts` và `shared/sdk.d.ts.txt`, toàn bộ công thức ở Mục 4 được thiết kế mới bám sát ràng buộc trong `gemini.md` và đặt thành hằng số rõ ràng để dễ tinh chỉnh cân bằng.

---

## 4. Thiết kế `shared/sdk.ts` (Luật game & Cân bằng tự động)

### 4.1. Chỉ số nhân vật & Ngân sách 100 điểm
Coder cấu hình `stats: { hp, speed, manaRegen }` với:
- Mỗi chỉ số là số nguyên, thuộc đoạn `[0, 70]` *(ngăn build cực đoan 0 máu/siêu tốc hoặc đứng im)*.
- Tổng `hp + speed + manaRegen <= 100`.
- Chỉ số thực tế do SDK tính:
  - `maxHp = 100 + hp * 4` (`100 .. 380` nếu cap 70, ví dụ 40 điểm = `260 HP`).
  - `maxMana = 100` (cố định).
  - `moveSpeed = 200 + speed * 2.2` px/s (`200 .. 354` px/s).
  - `manaRegen = 6 + manaRegen * 0.25` mana/s (`6 .. 23.5` mana/s).

### 4.2. Sáu loại kỹ năng & Hard Caps (`defineSkill`)
Mỗi skill có `name` (1–24 ký tự), `type`, `color` (`#RRGGBB`), `effects?: SkillEffect[]` (tối đa **2 hiệu ứng** khác loại/chiêu), `hooks?: SkillHooks`.

| Loại (`type`) | Tham số & Hard Cap | Ghi chú Engine |
|---|---|---|
| `PROJECTILE` | `damage: [5, 55]`, `speed: [250, 900]`, `radius: [6, 22]`, `maxDuration: [0.4, 2.5]`, `homing?: boolean`, `piercing?: boolean`, `wallPass?: boolean` | `homing` tự bẻ hướng `0.04 rad/tick`; `piercing` nhớ target ID đã trúng |
| `AOE_ZONE` | `damage: [10, 75]`, `radius: [40, 140]`, `delay: [0.35, 1.5]`, `duration: [0.1, 2.0]` | Tầm đặt tối đa `420px`. Nếu `duration <= 0.15`: nổ 1 lần duy nhất (`damage`). Nếu `duration > 0.15`: nổ theo nhịp mỗi `0.25s` (`N = max(1, round(duration / 0.25))`), mỗi nhịp gây `damage / N` để tổng đúng bằng `damage`. `LIFESTEAL` tính theo sát thương từng nhịp, `SLOW` làm mới mỗi nhịp, còn `STUN`/`KNOCKBACK`/`onHit` chỉ kích **1 lần / mục tiêu / vùng**. |
| `DASH` | `distance: [80, 260]`, `iFrameDuration: [0, 0.35]`, `damage: [0, 40]` | Lướt `0.15s`, dừng khi đụng tường/cột; gây sát thương tối đa 1 lần/lướt |
| `SHIELD` | `absorb: [20, 110]`, `duration: [1.0, 5.0]` | Hết giờ trừ phần khiên dư của riêng chiêu này |
| `TRAP` | `damage: [15, 70]`, `radius: [25, 70]`, `maxActive: [1, 3]`, `duration: [6, 20]` | Đặt cách tối đa `120px`, kích hoạt sau `0.5s`; quá `maxActive` xóa bẫy cũ nhất |
| `SUMMON` | `damage: [5, 22]`, `hp: [20, 90]`, `speed: [100, 240]`, `duration: [4, 12]`, `maxActive: [1, 2]` | Đánh cận chiến mỗi `1.0s` khi cách `< 36px`; quá `maxActive` xóa đệ cũ nhất |

**Hard Caps hiệu ứng (`SkillEffect`):**
- `{ type: "KNOCKBACK", force: [50, 350] }` (chỉ trên chiêu có va chạm/gây sát thương)
- `{ type: "LIFESTEAL", ratio: [0.05, 0.4] }` (chỉ trên chiêu có `damage > 0`)
- `{ type: "STUN", duration: [0.2, 1.0] }` (sau khi hết choáng tự cấp `2.0s` miễn choáng)
- `{ type: "SLOW", ratio: [0.1, 0.5], duration: [0.5, 3.0] }` (không cộng dồn, lấy `ratio` lớn nhất)

### 4.3. Công thức tính `powerScore`, `mana`, `cooldown`, `castTime`
Tất cả công thức là hàm thuần trong `shared/sdk.ts`:
- `basePower` theo loại chiêu:
  - `PROJECTILE`: `damage * 0.9 + (speed / 900) * 10 + (radius / 22) * 8 + maxDuration * 4 + (homing ? 12 : 0) + (piercing ? 10 : 0) + (wallPass ? 10 : 0)`
  - `AOE_ZONE`: `damage * 0.85 + (radius / 140) * 20 - (delay - 0.35) * 10 + (duration <= 0.15 ? 6 : 0)`
  - `DASH`: `(distance / 260) * 20 + iFrameDuration * 65 + damage * 0.8`
  - `SHIELD`: `absorb * 0.5 + duration * 4`
  - `TRAP`: `damage * 0.7 + (radius / 70) * 10 + (maxActive - 1) * 10`
  - `SUMMON`: `damage * 1.4 + hp * 0.28 + (speed / 240) * 10 + duration * 1.5 + (maxActive - 1) * 14`
- `effectsPower`:
  - `KNOCKBACK`: `force * 0.04`
  - `LIFESTEAL`: `ratio * 40`
  - `STUN`: `duration * 34`
  - `SLOW`: `ratio * duration * 14`
- `hooksPower`: `(hasOnCast ? 3 : 0) + (hasOnProjectileTick ? 4 : 0) + (hasOnHit ? 3 : 0)`
- `powerScore = round1(max(10, basePower + effectsPower + hooksPower))`
- Chi phí suy ra:
  - `mana = clamp(round(8 + powerScore * 0.42), 8, 65)`
  - `cooldown = clamp(round1(1.2 + powerScore * 0.085), 1.0, 12.0)` (giây)
  - `castTime`:
    - `DASH` / `SHIELD`: `clamp(round2(0.03 + powerScore * 0.0012), 0, 0.12)`
    - `PROJECTILE`: `clamp(round2(0.08 + powerScore * 0.004), 0.08, 0.45)`
    - `AOE_ZONE`: `clamp(round2(0.15 + powerScore * 0.0045), 0.15, 0.55)`
    - `TRAP` / `SUMMON`: `clamp(round2(0.15 + powerScore * 0.003), 0.15, 0.40)`

### 4.4. Nội tại (`PassiveInput`)
- `name` (1–24 ký tự)
- `trigger`: `"ON_HIT" | "ON_DAMAGED" | "ON_LOW_HP" | "ON_SKILL_CAST" | "PERIODIC"`
  - `ON_LOW_HP` kích hoạt khi `hp / maxHp < 0.35`.
  - `PERIODIC` yêu cầu `cooldown >= 5` giây; các trigger khác `cooldown: [3, 25]` giây.
- `action` (chọn 1):
  - `{ type: "HEAL", amount: [5, 35] }`
  - `{ type: "SHIELD", amount: [10, 45], duration: [1, 4] }`
  - `{ type: "MANA_RESTORE", amount: [8, 30] }`
  - `{ type: "SPEED_BOOST", ratio: [0.1, 0.35], duration: [1, 3] }`
  - `{ type: "BONUS_DAMAGE", amount: [5, 25] }` *(chỉ hợp lệ với `ON_HIT` — cộng ngay vào cú đánh đó; hoặc `ON_SKILL_CAST` — cấp buff cường hóa `4.0s` cộng vào **cú đánh kế tiếp** trúng địch rồi tiêu hao)*
- **Cơ chế kích lại `ON_LOW_HP`:** Dùng cờ **threshold latch** — chỉ kích khi máu tụt xuống dưới `35%` (và đang hết cooldown), chỉ nạp lại cờ khi máu hồi vượt `40%` (tránh tự hồi máu vô hạn khi đứng dưới 35%).

### 4.5. Chống Getter & Chữ ký xác thực
- Helper `snapshotPlainObject()` đọc **đúng 1 lần** từng thuộc tính được phép, kiểm tra `Object.getOwnPropertyDescriptor(obj, key)` **không phải accessor** (`get`/`set` bị từ chối với lỗi rõ ràng), sao chép sang object thuần mới và gọi `deepFreeze`.
- Bên trong `shared/sdk.ts`, `verifiedSkills = new WeakSet<object>()` và `verifiedFighters = new WeakSet<object>()` bảo vệ khỏi giả mạo object literal không qua `defineSkill` / `defineFighter`.
- `isVerifiedFighter(x)` chạy **ngay trong worker trên scope tin cậy** (nơi import `shared/sdk.ts` thật), không phụ thuộc vào việc truyền object qua IPC.

### 4.6. Quét tĩnh `auditFighterSource(code, "@arena/sdk")`
1. Giới hạn kích thước mã nguồn `<= 32_768` bytes.
2. Loại bỏ comment (`//`, `/* */`) cẩn thận mà vẫn giữ chuỗi literal để tránh false-positive trong ghi chú.
3. Mọi câu lệnh `import` (kể cả `import type`) chỉ được phép lấy từ `"@arena/sdk"`. Cấm dynamic `import(...)`, cấm `export ... from`.
4. Chặn từ khóa/API nguy hiểm: `window`, `document`, `globalThis`, `global`, `process`, `require`, `module`, `exports`, `eval`, `Function`, `AsyncFunction`, `GeneratorFunction`, `Proxy`, `Reflect`, `__proto__`, `prototype`, `constructor`, `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `fetch`, `XMLHttpRequest`, `WebSocket`, `Buffer`, `SharedArrayBuffer`, `Atomics`, `WebAssembly`, `importScripts`, `child_process`, `while\s*\(\s*true\s*\)`, `for\s*\(\s*;\s*;\s*\)`, `fs`.
5. Bắt buộc có `export default` xuất kết quả từ `defineFighter(...)`.

### 4.7. `SkillHooks`, `ArenaSnapshot` & `SkillCommandAPI`
- Ba hook:
  - `onCast(ctx)` — chạy khi `castTimer` về `0` và chiêu **thực sự kích hoạt** (không chạy lúc mới bấm nếu bị choáng ngắt giữa chừng).
  - `onProjectileTick(ctx)` — chạy mỗi tick cho đạn gốc còn sống.
  - `onHit(ctx)` — chạy khi chiêu (`PROJECTILE`, `AOE_ZONE` 1 lần/vùng, `DASH`, `TRAP`, `SUMMON`) **đánh trúng fighter đối thủ**. Bắn trúng `SUMMON` địch vẫn gây sát thương, `LIFESTEAL` và `KNOCKBACK` nhưng **không** gọi `onHit` và không gắn dấu ấn.
- `ctx` chứa `snapshot` (đã `deepFreeze`: thời gian trận, `self`, `enemy`, `projectile` nếu có, danh sách `pillars`), `tick`, `aim: { x, y }`, và `cmd: SkillCommandAPI`.
- Phương thức của `SkillCommandAPI` (được ghi thành danh sách `SkillCommand[]` trong worker và gửi về `CommandProcessor.ts` kẹp trần):
  - `steerTowards(target: { x: number; y: number })` — **chỉ trong `onProjectileTick`**, kẹp `±0.12 rad/tick`.
  - `steerAngle(deltaRad: number)` — **chỉ trong `onProjectileTick`**, kẹp `±0.12 rad/tick`.
  - `split(count: 2 | 3)` — **chỉ trong `onProjectileTick`**, chỉ 1 lần/đạn (`splitCount === 0`), khi tổng thực thể (projectile + trap + summon) của chủ `< 12`. Góc tách: `2 -> [-25°, +25°]`, `3 -> [-30°, 0°, +30°]`; đạn con kế thừa `color`, `speed`, `wallPass`, `piercing`, `homing`, `effects`, thời gian sống còn lại, nhận `damage = parent.damage / count`, `radius = max(4, parent.radius * 0.75)`, `splitCount = 1`, **không kế thừa `hooks`** (để tránh nhân bội hook). Đạn gốc bị thay thế bởi các đạn con.
  - `addMark(tag: string, durationSec: number)` — **chỉ trong `onHit` trúng fighter địch**; tối đa `5` tầng/`tag`, thời hạn kẹp `[0.2, 4.0]` giây.
  - `consumeMark(tag: string, effect: "BONUS_DAMAGE" | "PULL" | "REDUCE_CD")` — **chỉ trong `onHit` trúng fighter địch**; xóa hết `n` tầng (`1..5`):
    - `BONUS_DAMAGE`: `n * 5` (tối đa `25`).
    - `PULL`: kéo địch về phía chủ `n * 40` px (tối đa `160px`, tôn trọng tường & cột).
    - `REDUCE_CD`: giảm hồi chiêu tất cả slot `n * 0.4` s (tối đa `1.6s`).
  - `reduceCooldown(slot: 0 | 1 | 2 | 3, sec: number)` — cho phép trong `onCast` và `onHit`; kẹp `[0, 1.5]` s, tối đa 1 lần cho mỗi lượt tung chiêu (`castId`).
  - `spawnVfx({ x, y, radius, color, duration, kind })` — cho phép trong cả 3 hook; `radius` kẹp `[5, 120]`, `duration` kẹp `[0.05, 1.0]`, tối đa `30` VFX toàn sân.

---

## 5. Sandbox `worker_threads` + `vm.Context` & CPU Watchdog

### 5.1. Quy trình 5 lớp khi lưu (`POST /api/fighter/save`)
1. `auditFighterSource(code, "@arena/sdk")` -> sai trả `400 { ok: false, errors }`.
2. `esbuild.transform(code, { loader: "ts", format: "cjs", target: "es2022" })` trong RAM (không ghi file chưa kiểm duyệt xuống ổ đĩa).
3. Spawn 1 **validation worker** tạm: tạo `vm.createContext(sandbox)` hoàn toàn trống (không `process`, `require`, `global`), chỉ bơm `defineSkill`, `defineFighter`, `Math` (safe clone), thực thi code CJS bằng `vm.runInContext(js, ctx, { timeout: 50 })`.
4. Kiểm tra `isVerifiedFighter(moduleExports.default)` ngay trong worker -> sai trả `400` kèm toàn bộ thông báo lỗi.
5. Nếu hợp lệ: trích xuất `FighterSummary` (JSON thuần + cờ `hasOnCast`, `hasOnProjectileTick`, `hasOnHit`), lưu file `server/storage/fighters/{userId}.ts` và giữ bản JS đã biên dịch trong bộ nhớ (để tạo battle worker khi vào trận hoặc đấu tập).

### 5.2. Giao thức Worker trong trận đấu (60Hz — chia pha tuần tự)
- Khi `GameRoom` khởi tạo, mỗi fighter người chơi có 1 persistent `SandboxRunner` (1 worker) nạp sẵn mã JS đã kiểm duyệt (Dummy ở phòng tập không cần worker).
- Vòng lặp tick có cờ `isTicking` để không bao giờ chạy chồng tick. Trong mỗi tick, `GameRoom` chia làm **3 pha tuần tự**, dùng **chung 1 ngân sách thời gian tích lũy `5ms` / fighter / tick** (và `2.0ms` cho bộ đếm 5 tick quá tải):
  - **Pha A (Trước vật lý):** Gom mọi `onCast` (chiêu vừa hết `castTimer`) + `onProjectileTick` thành 1 `HOOK_BATCH` song song cho 2 worker -> áp dụng ngay `steer`, `split`, `reduceCooldown`, `spawnVfx`.
  - **Pha B (Vật lý & Va chạm):** Cập nhật vị trí, đạn, dash, bẫy, đệ, AoE, Sudden Death và ghi nhận các sự kiện trúng fighter địch trong tick này.
  - **Pha C (Sau va chạm):** Nếu có sự kiện `onHit`, gửi thêm 1 `HOOK_BATCH` song song dùng **phần ngân sách còn lại** (`max(1, 5 - usedMs)`) -> áp dụng ngay `addMark`, `consumeMark`, `reduceCooldown`, `spawnVfx` lên đúng cú đánh vừa xảy ra.
- Mỗi batch có `reqId` riêng; worker chạy tuần tự từng hook với `deepFreeze(ctx)` và `timeout: 5ms`, đo thời gian bằng `performance.now()`, trả về `{ reqId, results: [{ hookId, commands, error? }], totalDurationMs }`.
- **Xử lý vi phạm (CPU Watchdog):**
  - **Quá hạn tổng `5ms` (treo vòng lặp):** `worker.terminate()` ngay lập tức, hủy bỏ commands đang chờ, phạt **Quá tải CPU** (`overloadStunTimer = 2.0s`, ngắt luôn `castTimer` hiện tại, **bỏ qua miễn choáng** để không lách phạt), tăng `stats.cpuOverloads`, đẩy thông báo cảnh báo lên HUD cả 2 máy, đồng thời respawn worker mới ở nền.
  - **Tổng `durationMs` trong tick > `2.0ms` suốt 5 tick liên tiếp có hook** hoặc **ném exception/runtime error**: phạt **Quá tải CPU** (`2.0s`), reset bộ đếm liên tiếp về `0`, thông báo HUD.
  - Thống kê `avgHookMs` = tổng thời gian hook / số tick có gọi hook (`0` nếu không có hook nào chạy).
  - Trong lúc worker đang respawn (trong khoảng phạt 2.0s), mọi hook tạm bỏ qua cho đến khi worker sẵn sàng lại.

---

## 6. Xác thực, Phân quyền & Giao thức (`shared/protocol.ts`)

### 6.1. Tài khoản & JWT
- Biến môi trường `.env`: `PORT=3000`, `HOST=0.0.0.0`, `JWT_SECRET`, `CODER1_PASS`, `CODER2_PASS`.
- Lúc khởi động server: hash mật khẩu `coder1` và `coder2` trong RAM bằng `bcryptjs` (nếu thiếu `.env` thì dùng giá trị mặc định cho môi trường dev và in cảnh báo rõ trên console).
- JWT payload: `{ userId: "coder1" | "coder2", role: "FIGHTER" }`, hết hạn `12h`.
- **Khóa 1 kết nối / nick (`activeSockets`):**
  - Ở Phòng chờ: đăng nhập máy mới sẽ phát sự kiện `session:kicked` rồi ngắt máy cũ, chuyển phiên sang máy mới.
  - Khi đang trong trận PvP: từ chối socket mới nếu socket cũ vẫn đang mở; chỉ cho phép kết nối lại khi socket cũ đã disconnect.

### 6.2. REST API
| Method & Path | Quyền | Body | Response |
|---|---|---|---|
| `POST /api/auth/login` | Công khai | `{ username, password }` | `200 { token, userId, role }` / `401 { error }` |
| `GET /api/fighter/me` | Bearer JWT | — | `200 { code, verifiedSummary \| null, lastSavedAt }` |
| `POST /api/fighter/save` | Bearer JWT | `{ code }` | `200 { ok: true, summary, lastSavedAt }` / `400 { ok: false, errors: string[] }` |

*Danh tính luôn lấy từ `req.user.userId`, không đọc `userId` từ body/URL.*

### 6.3. Socket.IO Events
Handshake: `auth: { token }` (fighter) hoặc `auth: { spectator: true }` (khán giả).

**Client → Server:**
- `lobby:setReady`: `{ ready: boolean }` (từ chối nếu chưa có fighter hợp lệ)
- `practice:start`: `{ dummyMoving: boolean }`
- `practice:toggleDummy`: `{ dummyMoving: boolean }` *(tiện bật/tắt hình nộm ngay trong phòng tập)*
- `practice:stop`: `{}`
- `battle:input`: `{ seq: number, moveX: -1|0|1, moveY: -1|0|1, aimX: number, aimY: number, castSlot: 0|1|2|3|null }`
- `battle:rematch`: `{ accept: boolean }`
- `battle:leaveResult`: `{}` (quay về Xưởng code, hủy cờ rematch)
- `ping:check`: callback/timestamp để đo Ping ms

**Server → Client:**
- `session:kicked`: `{ reason: string }`
- `lobby:status`: `{ coder1: PlayerLobbyState, coder2: PlayerLobbyState, matchInProgress: boolean }` (`PlayerLobbyState = { online, hasValidFighter, isReady }`, **không chứa code/tên chiêu/chỉ số**)
- `match:countdown`: `{ seconds: number }` (`3, 2, 1`)
- `match:start`: `{ matchId, mode: "PVP" | "PRACTICE", mySlot: "coder1" | "coder2" | "SPECTATOR", selfMeta, opponentMeta: { slot, name, color } }` *(chỉ gửi tên/phím/chi phí 4 chiêu + nội tại của chính mình; khán giả chỉ nhận tên/màu cả 2)*
- `match:state`: `RenderState` (gửi ở **30Hz**, client nội suy mượt **60 FPS**): fighters (vị trí, góc nhìn, hp, maxHp, shield, mana, maxMana, cooldowns, passiveCd, castProgress, states `stun`/`overload`/`immune`/`slow`/`iframe`, marks), projectiles, zones, traps (có `ownerSlot` để client tự vẽ mờ `0.22` cho địch, `0.55` cho khán giả, `1.0` cho chủ), summons, vfx, `zoneRadius`, `timeRemaining`, `paused`, `cpuWarning`.
- `match:paused`: `{ disconnectedUser, waitSeconds }`
- `match:end`: `{ winner: "coder1" | "coder2" | "DRAW", reason: "KO" | "TIMEOUT" | "DISCONNECT", durationSec, stats, fullLoadouts }` *(mở khóa đầy đủ chỉ số, 4 chiêu, nội tại của cả 2 bên)*

---

## 7. Engine 60Hz & Luật Đấu trường (`server/src/engine/`)

- **Bản đồ:** `1200 × 720` px. Spawn: `coder1 (180, 360)`, `coder2 (1020, 360)`. Hitbox fighter: bán kính `22px`.
- **4 cột vật cản đối xứng:** bán kính `45px` tại `(420, 210)`, `(420, 510)`, `(780, 210)`, `(780, 510)`.
  - Fighter & summon trượt dọc theo viền cột khi va chạm (resolve push-out).
  - Đạn thường chạm cột/viền bị hủy; đạn `wallPass` bay xuyên cột nhưng vẫn hủy ở viền sân.
- **Vòng đấu:** `180` giây. Trong **30 giây cuối** (`timeRemaining <= 30`), vòng bo đỏ tâm `(600, 360)` thu hẹp tuyến tính từ bán kính `700px` về `120px`; đứng ngoài vòng bo mất `8 HP/giây` (bỏ qua khiên? **Trừ vào máu trực tiếp** để tránh kéo dài trận bằng khiên — quyết định thiết kế).
- **Vận chiêu (`castTime`):** Khi bấm chiêu hợp lệ, trừ Mana ngay, bật Cooldown và chạy `castTimer` (tốc chạy giảm 60%). Khi `castTimer` về `0` mới kích hoạt chiêu về hướng chuột `(aimX, aimY)` hiện tại. Nếu bị `STUN` hoặc `CPU OVERLOAD` lúc đang vận chiêu -> hủy cast (Mana & Cooldown đã tiêu).
- **Phòng tập hình nộm (`PRACTICE`):** Server tạo 1 `GameRoom` riêng chứa fighter của coder đó và 1 Dummy (`HP 500`, tự hồi đầy sau 3s nếu bị hạ, không phản công). Hỗ trợ đổi chế độ đứng yên / chạy qua lại ngay trong phòng tập, không ảnh hưởng PvP.
- **Tạm dừng & Reconnect (PvP):** Khi 1 bên mất kết nối giữa trận, `GameRoom` đóng băng toàn bộ tick (timer, cooldown, đạn, vòng bo) tối đa **15 giây** và phát `match:paused` mỗi giây. Reconnect kịp -> tiếp tục đúng trạng thái; quá 15 giây -> xử thua kỹ thuật (`reason: "DISCONNECT"`).
- **Thắng/Thua:** `HP <= 0` -> đối thủ thắng (`KO`); cả 2 cùng `<= 0` cùng tick -> `DRAW`; hết `180s` -> so `% HP` (`hp / maxHp`), bằng nhau -> `DRAW`.

---

## 8. Thiết kế Giao diện 4 Màn hình (`client/`)

Phong cách tối hiện đại kiểu IDE/Esports (nền `#0f172a`, viền mảnh sắc nét, điểm nhấn màu theo fighter, typography monospace cho code/số liệu).

1. **`LoginPage`:** Chọn nhanh hoặc nhập `coder1` / `coder2`, ô mật khẩu, nút **Đăng nhập**, nút phụ **Vào xem trận đấu (Khán giả)**.
2. **`WorkshopLobby` (bố cục 70% trái — 30% phải):**
   - Trái: Monaco Editor (TypeScript) tự nạp `sdk.d.ts.txt`, thanh công cụ (**Tải mẫu chuẩn**, **Nạp file `.ts`**, **Tải code về máy**), Console hiển thị lỗi TS / `auditFighterSource` / SDK bên dưới.
   - Phải: Nút **Kiểm tra & Lưu**, bảng phân tích chỉ số (`HP`, `Speed`, `Mana Regen`) + 4 chiêu với `Mana`, `Cooldown`, `Cast Time`, `Power Score` & Nội tại; nút **Đấu thử với Hình nộm**; khung trạng thái `Coder 1` vs `Coder 2` (Online/Offline, Valid, Ready); nút **Khóa bài & Sẵn sàng** (chuyển Editor sang read-only khi Ready; có thể Hủy Ready nếu đối thủ chưa Ready).
3. **`BattleArena`:**
   - Canvas `1200×720` tự co giãn giữ tỷ lệ khung hình theo màn hình. **Nội suy tuyến tính (`lerp`)** giữa 2 gói `match:state` gần nhất để chuyển động mượt 60 FPS kể cả khi mạng gửi 30Hz.
   - Điều khiển: `WASD` (8 hướng), chuột ngắm 360° (vẽ đường ngắm mảnh + tâm ngắm), **Chuột trái** (Slot 0), **Chuột phải** (Slot 1 — chặn context menu), **`Q`** (Slot 2), **`E`/`Space`** (Slot 3).
   - HUD trên: Máu + Khiên (trắng) + Mana hai bên, đồng hồ 180s ở giữa, Ping (ms) góc phải; trong `PRACTICE` thêm nút bật/tắt Hình nộm di chuyển & nút thoát về Xưởng.
   - HUD dưới: 4 ô chiêu (tên, phím, đếm ngược hồi chiêu, báo thiếu Mana) + ô Nội tại.
   - HUD trên đầu nhân vật: Tên, thanh vận chiêu, icon/nhãn `STUN`, `MIỄN CHOÁNG`, `SLOW`, `QUÁ TẢI CPU`, số tầng dấu ấn.
   - Overlay đếm ngược `3-2-1` và overlay tạm dừng mất kết nối `15s`.
4. **`ResultModal`:** Công bố người thắng, lý do, thời lượng; bảng đối chiếu chỉ số & toàn bộ 4 chiêu + nội tại của cả 2 bên; thống kê (sát thương gây ra, sát thương chặn bằng khiên, số lần trúng chiêu, số lần quá tải CPU, thời gian Hook TB ms); nút **Đấu lại ngay (Rematch)** và **Quay về Xưởng chỉnh code**.

---

## 9. Kế hoạch kiểm thử (bám sát QA Checklist trong đặc tả)

1. **Unit / Integration Tests (`npm test`):**
   - `shared/sdk.ts`: kiểm tra budget 100 điểm, Hard Caps, công thức chi phí, chống `get damage()` accessor, giả mạo object literal không qua `defineSkill`/`defineFighter`, và `auditFighterSource` chặn `process`, `require`, `eval`, `while(true)`, import lạ.
   - `SandboxRunner`: kiểm tra vòng lặp `for (let i=0; i<1e9; i++) {}` trong Hook bị ngắt cứng sau 5ms, không treo server, respawn thành công.
   - `CommandProcessor` & `Physics`: kiểm tra kẹp trần `steer`, `split` (chỉ 1 lần, trần 12 thực thể), `addMark`/`consumeMark`, `reduceCooldown`, miễn choáng `2.0s`, va chạm 4 cột.
   - `Auth & Storage`: đảm bảo JWT `coder1` không thể đọc/ghi `coder2`.
2. **E2E / Thủ công trên trình duyệt:**
   - Mở 2 tab/máy đăng nhập `coder1` và `coder2` + 1 tab Khán giả.
   - Xác minh `lobby:status` / `match:start` không rò rỉ code hay chiêu đối thủ.
   - Kiểm tra Practice Mode với Hình nộm đứng yên & di chuyển.
   - Kiểm tra PvP WASD + chuột, ngắt kết nối 1 máy rồi nối lại trong 15s, Sudden Death 30s cuối, và `ResultModal` mở khóa đủ thông tin.
