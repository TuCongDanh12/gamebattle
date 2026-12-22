# ĐẶC TẢ KỸ THUẬT: ARENA BATTLE ONLINE — GAME ĐỐI KHÁNG 2D CHO 2 LẬP TRÌNH VIÊN (2 TÀI KHOẢN / 2 MÁY)

## 1. Tổng quan dự án

**Arena Battle Online** là web game đối kháng 2D góc nhìn từ trên xuống (Top-Down Arena) chạy thời gian thực ở 60 FPS qua mạng LAN hoặc Internet dành cho **2 tài khoản riêng biệt (`coder1` và `coder2`)** chơi trên **2 máy tính khác nhau**.

Trải nghiệm của mỗi lập trình viên gồm 2 giai đoạn ngay trên trình duyệt:
1. **Giai đoạn Lập trình (Xưởng Code):** Mỗi người đăng nhập đúng tài khoản của mình trên máy riêng, tự do viết mã TypeScript để phân bổ chỉ số, lắp ghép 4 kỹ năng chủ động, 1 nội tại và lập trình quỹ đạo/combo bằng `SkillHooks`. Hai bên **không thấy code và không sửa được nhân vật của nhau**.
2. **Giai đoạn Đối kháng (Đấu trường thời gian thực):** Khi cả hai khóa bài và bấm Sẵn sàng, máy chủ kéo cả hai vào đấu trường. Cả hai máy cùng điều khiển bằng **WASD + Chuột để ngắm bắn 360°** và chiến đấu trực tiếp.

### Nguyên tắc kiến trúc bắt buộc
* **Server-Authoritative (Máy chủ nắm toàn quyền):** Toàn bộ vòng lặp vật lý, tính máu, Mana, hồi chiêu, va chạm và thực thi Hook kỹ năng đều chạy trên **Server**. Trình duyệt (Client) chỉ làm 2 việc: gửi tín hiệu phím/chuột lên Server và vẽ lại trạng thái Server gửi về. Mọi hành vi mở DevTools (F12) sửa biến trên trình duyệt đều vô tác dụng.
* **Cân bằng tự động:** Coder không được tự điền Mana hay Cooldown. `shared/sdk.ts` tự tính chi phí và độ trễ vận chiêu theo sức mạnh của từng kỹ năng.
* **Cô lập mã nguồn người chơi (Server Sandbox):** Code của `coder1` và `coder2` gửi lên Server phải qua bộ lọc tĩnh (`auditFighterSource`), biên dịch sang JS và chạy trong môi trường cô lập có giới hạn thời gian thực thi (timeout) để tránh làm treo Server hoặc đọc trộm dữ liệu.

---

## 2. Công nghệ sử dụng (Tech Stack)

Dự án tổ chức theo mô hình Monorepo (npm/pnpm workspaces):
* **Ngôn ngữ chung:** TypeScript (`"strict": true`).
* **Frontend (`client/`):** Vite + React + TypeScript + HTML5 Canvas 2D + **Monaco Editor** (`@monaco-editor/react`) để coder viết code có gợi ý cú pháp như VS Code + `socket.io-client`.
* **Backend (`server/`):** Node.js + Express + **Socket.IO** (WebSocket thời gian thực) + `bcryptjs` + `jsonwebtoken` (JWT Auth) + `esbuild` (biên dịch code TS của coder trong dưới 20ms) + **`isolated-vm`** (hoặc Node `worker_threads` + `vm.Context`) để chạy code nhân vật an toàn.
* **Lưu trữ dữ liệu:** File JSON/TS trên ổ đĩa (`server/storage/`) hoặc SQLite — không cần dựng database nặng.

---

## 3. Cấu trúc thư mục dự án

```text
arena-battle-online/
├── package.json                    # Quản lý workspace: shared, server, client
├── PROJECT_SPEC.md                 # File đặc tả này
├── .env.example                    # Cấu hình PORT, JWT_SECRET, mật khẩu coder1 & coder2
├── shared/                         # Dùng chung giữa Server & Client
│   ├── sdk.ts                      # [KHÓA CỨNG] Bộ luật, Hard Caps, tính chi phí & auditFighterSource
│   ├── sdk.d.ts.txt                # Bản khai báo kiểu (string) nạp vào Monaco Editor để gợi ý code
│   └── protocol.ts                 # Định nghĩa kiểu gói tin REST API & WebSocket (Input, RenderState)
├── server/
│   ├── src/
│   │   ├── index.ts                # Khởi chạy Express + Socket.IO + phục vụ static build của client
│   │   ├── auth/
│   │   │   ├── authRoutes.ts       # API đăng nhập, cấp JWT
│   │   │   └── authMiddleware.ts   # Chặn truy cập trái quyền giữa coder1 và coder2
│   │   ├── compiler/
│   │   │   ├── FighterCompiler.ts  # Chạy auditFighterSource -> esbuild -> kiểm duyệt defineFighter
│   │   │   └── SandboxRunner.ts    # Chạy code & Hook của coder trong môi trường cô lập + CPU Watchdog
│   │   ├── engine/                 # Toàn bộ lõi game chạy độc quyền trên Server
│   │   │   ├── types.ts            # Thực thể nội bộ (Fighter, Projectile, Zone, Trap, Summon, VFX)
│   │   │   ├── ArenaMap.ts         # Bản đồ 1200x720 + 4 cột vật cản đối xứng
│   │   │   ├── Physics.ts          # Di chuyển, va chạm hình tròn - tường - cột
│   │   │   ├── CommandProcessor.ts # Thực thi & kẹp trần SkillCommandAPI (steer, split, mark...)
│   │   │   └── GameRoom.ts         # Quản lý vòng lặp 60Hz cho phòng đấu thật & phòng tập hình nộm
│   │   └── sockets/
│   │       └── MatchManager.ts     # Quản lý trạng thái Online, Ready, Countdown, Reconnect 15s
│   └── storage/
│       └── fighters/
│           ├── coder1.ts           # Mã nguồn nhân vật đã lưu của Coder 1 (mặc định có mẫu sẵn)
│           └── coder2.ts           # Mã nguồn nhân vật đã lưu của Coder 2 (mặc định có mẫu sẵn)
└── client/
    ├── index.html
    └── src/
        ├── App.tsx                 # Điều phối: Login -> WorkshopLobby -> BattleArena -> ResultModal
        ├── services/
        │   ├── api.ts              # Gọi REST API có gắn Bearer JWT
        │   └── socket.ts           # Quản lý kết nối Socket.IO có gắn JWT handshake
        ├── pages/
        │   ├── LoginPage.tsx       # Màn hình đăng nhập coder1 / coder2 / Khán giả
        │   ├── WorkshopLobby.tsx   # Trình soạn code Monaco + Bảng chỉ số + Trạng thái đối thủ
        │   └── BattleArena.tsx     # Canvas 1200x720 + HUD + Bắt phím WASD & Chuột
        └── render/
            └── CanvasRenderer.ts   # Vẽ đấu trường, nội suy chuyển động mượt (interpolation), tâm ngắm
```

---

## 4. Hệ thống Tài khoản, Phân quyền & Bảo mật

### 4.1. Tài khoản và Xác thực
Cấu hình sẵn 2 tài khoản thi đấu cố định trong biến môi trường `.env` (khởi tạo lúc chạy Server, mật khẩu băm bằng `bcrypt`):
* `coder1` (vai trò `FIGHTER`, slot `coder1`)
* `coder2` (vai trò `FIGHTER`, slot `coder2`)
* Tùy chọn thêm nút **"Vào xem (Khán giả)"** (vai trò `SPECTATOR`, không cần mật khẩu hoặc dùng mã phòng) để màn hình thứ 3 chiếu trận đấu lên máy chiếu/livestream.

Quy tắc phiên đăng nhập:
* Khi đăng nhập thành công, Server trả về JWT chứa `{ userId: "coder1" | "coder2", role }`.
* **Khóa độc quyền 1 kết nối/nick:** Server lưu ánh xạ `activeSockets[userId] = socket.id`. Nếu `coder1` đăng nhập ở máy thứ 2:
  * Khi đang ở Phòng chờ: ngắt kết nối máy cũ và chuyển phiên sang máy mới.
  * Khi đang trong Trận đấu: chỉ cho phép kết nối lại nếu kết nối cũ đã ngắt (tránh bị phá phiên giữa trận).

### 4.2. Phân quyền tuyệt đối giữa 2 Coder
* API `GET /api/fighter/me` và `POST /api/fighter/save` lấy danh tính hoàn toàn từ JWT (`req.user.userId`), **không nhận `userId` từ body/URL**. Do đó `coder1` không thể đọc hay ghi đè file `coder2.ts`.
* Trong giai đoạn Phòng chờ (`WorkshopLobby`), Server **tuyệt đối không gửi** mã nguồn, tên kỹ năng hay chỉ số của đối thủ sang máy bên kia để giữ bí mật chiến thuật. Chỉ gửi trạng thái: `online`, `hasValidFighter`, `isReady`.

### 4.3. Quy trình kiểm duyệt & Chạy Sandbox trên Server (5 lớp chống gian lận)
Mỗi khi một coder bấm **"Kiểm tra & Lưu"**, Server xử lý theo đúng thứ tự sau:
1. **Quét tĩnh (`auditFighterSource`):** Truyền mã nguồn vào `auditFighterSource(code, "@arena/sdk")`. Chặn mọi `import` ngoài `"@arena/sdk"`, chặn `window`, `document`, `globalThis`, `process`, `require`, `eval`, `Function`, `Proxy`, `Reflect`, `__proto__`, `prototype`, `setTimeout`, `setInterval`, `while(true)`.
2. **Biên dịch (`esbuild`):** Biên dịch TypeScript sang JavaScript chuẩn (format IIFE hoặc CommonJS trong bộ nhớ RAM, không ghi file thực thi chưa kiểm duyệt ra ổ cứng).
3. **Nạp vào Sandbox cô lập (`SandboxRunner.ts`):**
   * Thực thi mã JS đã biên dịch trong ngữ cảnh hoàn toàn trống (dùng `isolated-vm` hoặc `vm.createContext` đặt trong `worker_threads`), chỉ bơm duy nhất 2 hàm `defineSkill` và `defineFighter` từ `shared/sdk.ts` cùng các hàm toán học `Math`.
   * Đặt `timeout: 50ms` cho bước khởi tạo nhân vật để chặn vòng lặp treo ngay lúc nạp.
4. **Kiểm tra chữ ký SDK:** Xác nhận giá trị xuất ra vượt qua `isVerifiedFighter(result)`. Nếu sai chỉ số, vượt ngân sách 100 điểm hoặc sai Hard Caps -> trả về HTTP `400` kèm danh sách lỗi chi tiết cho trình soạn code hiển thị.
5. **CPU Watchdog trong trận đấu:**
   * Mỗi lần Engine gọi Hook (`onCast`, `onProjectileTick`, `onHit`), truyền bản sao `ArenaSnapshot` đã `deepFreeze` và chạy với `timeout` cứng **5ms**.
   * Nếu tổng thời gian chạy Hook của một nhân vật vượt quá `2.0ms` trong **5 frame liên tiếp** (hoặc văng lỗi timeout/exception) -> tự động phạt **Quá tải CPU** (tự choáng 2.0 giây, đặt lại bộ đếm) và thông báo trên HUD của cả hai máy.

---

## 5. Đặc tả 4 Màn hình & Trải nghiệm người dùng

### Màn hình 1: Đăng nhập (`LoginPage`)
* Form gọn gồm: Chọn/nhập tên tài khoản (`coder1` hoặc `coder2`), nhập mật khẩu, nút **Đăng nhập**.
* Nút phụ **"Vào xem trận đấu (Khán giả)"**.

### Màn hình 2: Xưởng Code & Phòng Chờ (`WorkshopLobby`)
Chia bố cục 2 cột (70% trái — 30% phải):
* **Cột trái (Trình soạn nhân vật của chính mình):**
  * Nhúng **Monaco Editor** cấu hình ngôn ngữ TypeScript, tự động nạp sẵn file `shared/sdk.d.ts.txt` vào `addExtraLib` để coder gõ `defineSkill({` là hiện gợi ý toàn bộ thuộc tính, kiểu hiệu ứng và hàm trong `SkillCommandAPI`.
  * Thanh công cụ phía trên Editor: nút **Tải mẫu chuẩn (Reset Template)**, nút **Nạp file `.ts` từ máy**, nút **Tải code về máy**.
  * Khung báo lỗi (Console) phía dưới Editor: hiện rõ lỗi cú pháp TS, lỗi vi phạm bảo mật (`auditFighterSource`) hoặc lỗi vượt ngưỡng chỉ số SDK.
* **Cột phải (Bảng phân tích & Ghép trận):**
  * **Nút "Kiểm tra & Lưu":** Gửi code lên Server biên dịch. Khi thành công, hiển thị bảng chỉ số thực tế (`HP`, `Speed`, `Mana Regen`) và bảng 4 kỹ năng với chi phí do Server tự tính (`Mana`, `Cooldown`, `Cast Time`, `Power Score`).
  * **Nút "Đấu thử với Hình nộm (Practice)":** Mở ngay phòng đấu riêng 1 người trên Server với 1 bot hình nộm (có thể bật/tắt chế độ đứng yên hoặc chạy qua lại) để coder tự kiểm tra đường đạn, tầm AoE và combo trước khi đấu thật.
  * **Khung trạng thái đối thủ:** Hiển thị `Coder 1` vs `Coder 2`, đèn báo Online/Offline, trạng thái `Đang code` hoặc `Đã sẵn sàng`.
  * **Nút "Khóa bài & Sẵn sàng (Ready)":** Chỉ bấm được khi nhân vật hiện tại đã lưu hợp lệ. Khi bấm, Editor chuyển sang chế độ chỉ đọc (có thể bấm Hủy sẵn sàng nếu đối thủ chưa Ready). Khi **cả hai đều Ready**, Server đếm ngược `3 - 2 - 1` và tự chuyển cả hai máy sang màn hình Đấu trường.

### Màn hình 3: Đấu trường (`BattleArena`)
* **Điều khiển thống nhất cho cả 2 máy (PC/Laptop):**
  * Di chuyển 8 hướng: `W` `A` `S` `D`
  * Ngắm hướng 360°: **Con trỏ chuột** (trên Canvas vẽ đường kẻ mảnh hướng từ nhân vật tới tâm ngắm).
  * 4 kỹ năng chủ động: **Chuột trái** (Slot 0), **Chuột phải** (Slot 1 — nhớ gọi `e.preventDefault()` chặn menu chuột phải), phím **`Q`** (Slot 2), phím **`E`** hoặc **`Space`** (Slot 3).
* **HUD trên màn hình:**
  * Phía trên: Thanh Máu + Khiên (trắng) + Thanh Mana của Coder 1 (trái) và Coder 2 (phải), đồng hồ đếm ngược **180 giây** ở giữa, chỉ số **Ping (ms)** góc trên.
  * Phía dưới: 4 ô kỹ năng của bản thân hiển thị tên, phím tắt, đếm ngược hồi chiêu, trạng thái không đủ Mana, cộng thêm biểu tượng Nội tại (sáng khi sẵn sàng / đếm ngược khi hồi).
  * Trên đầu nhân vật: Tên tài khoản, thanh tiến trình vận chiêu (`castTime`), biểu tượng trạng thái (`Stun`, `Miễn choáng`, `Slow`, `Quá tải CPU`, `Số tầng dấu ấn`).
* **Sudden Death:** Còn 30 giây cuối, vòng bo đỏ thu hẹp dần về tâm sân `(600, 360)`. Đứng ngoài vòng bo mất `8 HP/giây`.
* **Mất kết nối (Disconnect / Reconnect):** Nếu 1 máy rớt mạng, trận đấu tạm dừng (tối đa **15 giây**) kèm bảng đếm ngược trên máy còn lại. Nếu kết nối lại kịp thì đánh tiếp; quá 15 giây xử thua kỹ thuật.

### Màn hình 4: Kết quả (`ResultModal`)
Hiển thị khi 1 bên `HP <= 0` hoặc hết 180 giây (ai còn % máu cao hơn thắng):
* Công bố người chiến thắng + thời lượng trận đấu.
* **Mở khóa thông tin đối thủ:** Lúc này hiển thị bảng đối chiếu chỉ số và tên + thông số 4 chiêu thức của cả 2 bên để 2 coder cùng phân tích khắc chế.
* Thống kê: Tổng sát thương gây ra, sát thương đã chặn bằng khiên, số chiêu trúng đích, số lần bị phạt quá tải CPU, thời gian chạy Hook trung bình (ms).
* Nút **"Đấu lại ngay (Rematch)"** (cả 2 cùng bấm sẽ vào thẳng ván mới) và nút **"Quay về Xưởng chỉnh code"**.

---

## 6. Giao thức REST API & WebSocket (`shared/protocol.ts`)

### 6.1. REST API
| Method & Endpoint | Quyền | Request Body | Response |
|---|---|---|---|
| `POST /api/auth/login` | Công khai | `{ username, password }` | `{ token, userId, role }` |
| `GET /api/fighter/me` | JWT (`coder1`/`coder2`) | — | `{ code, verifiedSummary \| null, lastSavedAt }` |
| `POST /api/fighter/save` | JWT (`coder1`/`coder2`) | `{ code: string }` | `{ ok: true, summary }` hoặc `400 { ok: false, errors: string[] }` |

### 6.2. Sự kiện WebSocket (Socket.IO)
Kết nối socket bắt buộc truyền `auth: { token }` trong handshake (hoặc `auth: { spectator: true }`).

**Client gửi lên Server:**
| Tên sự kiện | Dữ liệu (Payload) | Ý nghĩa |
|---|---|---|
| `lobby:setReady` | `{ ready: boolean }` | Khóa bài / Hủy sẵn sàng đấu thật |
| `practice:start` | `{ dummyMoving: boolean }` | Mở phòng đấu tập riêng 1 người với Hình nộm |
| `practice:stop` | `{}` | Thoát phòng tập về Xưởng code |
| `battle:input` | `{ seq, moveX, moveY, aimX, aimY, castSlot }` | Gửi điều khiển ở tần số 30–60Hz (`moveX/Y` là `-1\|0\|1`, `aimX/Y` là tọa độ chuột trên sân `1200x720`, `castSlot` là `0\|1\|2\|3\|null`) |
| `battle:rematch` | `{ accept: boolean }` | Xác nhận đấu lại ngay sau trận |

**Server gửi xuống Client:**
| Tên sự kiện | Dữ liệu (Payload) | Ý nghĩa |
|---|---|---|
| `lobby:status` | `{ coder1: PlayerLobbyState, coder2: PlayerLobbyState, matchInProgress: boolean }` | Cập nhật trạng thái Online / Valid / Ready của 2 bên (không lộ code) |
| `match:countdown` | `{ seconds: number }` | Đếm ngược `3, 2, 1` trước khi vào đấu trường |
| `match:start` | `{ matchId, mode: "PVP" \| "PRACTICE", mySlot, fightersMeta }` | Khởi tạo màn hình đấu trường (chỉ gửi tên, màu, danh sách tên/phím 4 chiêu của chính mình) |
| `match:state` | `RenderState` (gửi 30Hz hoặc 60Hz) | Toàn bộ vị trí nhân vật, máu, mana, khiên, cooldowns, danh sách đạn, vùng AoE, bẫy (ẩn bẫy địch ở mức mờ), đệ, VFX, bán kính vòng bo, thời gian còn lại |
| `match:paused` | `{ disconnectedUser, waitSeconds }` | Tạm dừng khi 1 bên rớt mạng |
| `match:end` | `{ winner, reason, stats, fullLoadouts }` | Kết thúc trận, gửi bảng thống kê và mở khóa chi tiết bộ chiêu của đối thủ |

---

## 7. Luật Engine cốt lõi (Chạy trên `server/src/engine/`)

### 7.1. Đấu trường & Vật lý
* **Kích thước:** `1200 x 720` px. Vòng lặp vật lý cố định `60Hz` (`dt = 1/60s`).
* **Điểm xuất phát:** `coder1` tại `(180, 360)`, `coder2` tại `(1020, 360)`. Hitbox nhân vật là hình tròn bán kính `22px`.
* **4 cột vật cản đối xứng:** Đặt 4 cột tròn bán kính `45px` tại `(420, 210)`, `(420, 510)`, `(780, 210)`, `(780, 510)`. Nhân vật không đi xuyên cột; đạn thường chạm cột bị hủy; đạn có hiệu ứng `WALL_PASS` bay xuyên cột (vẫn hủy ở viền sân).
* **Tối ưu mượt trên Client (`CanvasRenderer.ts`):** Client lưu 2 gói `match:state` gần nhất và nội suy tuyến tính (`lerp`) vị trí nhân vật & đạn giữa 2 mốc thời gian (độ trễ hiển thị ~33ms) để hình ảnh mượt 60 FPS kể cả khi mạng có độ trễ nhẹ.

### 7.2. Xử lý 6 loại kỹ năng với điều khiển Chuột
Khi Server nhận `castSlot` hợp lệ (không bị Stun, không đang vận chiêu, đủ Mana, hết Cooldown), Server trừ Mana, bật Cooldown và chạy `castTimer = skill.cost.castTime` (giảm 60% tốc chạy lúc vận chiêu). Khi `castTimer` về 0, kích hoạt chiêu theo hướng chuột `(aimX, aimY)`:

| Loại kỹ năng | Xử lý trên Server | Hiển thị trên Client |
|---|---|---|
| **PROJECTILE** | Tạo đạn tại vị trí nhân vật bay thẳng về hướng chuột với tốc độ `speed`, tồn tại tối đa `maxDuration`. Mỗi tick gọi `onProjectileTick`. Nếu có `HOMING`, tự xoay nhẹ về địch (`0.04 rad/tick`). Nếu có `PIERCING`, ghi nhớ ID mục tiêu đã trúng để không gây sát thương lặp mỗi frame. | Hình tròn màu `skill.color` + vệt đuôi mờ. |
| **AOE_ZONE** | Đặt tâm vùng nổ ngay tại tọa độ chuột `(aimX, aimY)`, kẹp khoảng cách tối đa **`420px`** tính từ nhân vật. Chờ hết `delay` mới kích nổ trong `duration`. Tổng sát thương đúng bằng `skill.damage`. | Lúc `delay`: vòng tròn nét đứt + vòng tròn đặc lớn dần báo thời điểm nổ. |
| **DASH** | Lướt quãng đường `distance` theo hướng chuột trong `0.15s` (dừng khi chạm tường/cột). Bật miễn sát thương & khống chế trong `iFrameDuration`. Nếu `damage > 0` và lướt qua địch, gây sát thương 1 lần + gọi `onHit`. | Dư ảnh dọc đường lướt + viền sáng trắng khi có `i-frame`. |
| **SHIELD** | Cộng lớp khiên `absorb` tồn tại tối đa `duration` giây. Sát thương nhận vào trừ khiên trước rồi mới trừ máu; hết giờ xóa phần khiên dư của chiêu này. | Vòng tròn bảo vệ quanh nhân vật. |
| **TRAP** | Đặt bẫy tại vị trí nhân vật (hoặc cách tối đa `120px` về phía chuột). Quá `maxActive` thì xóa bẫy cũ nhất. Sau `0.5s` kích hoạt, địch bước vào bán kính `radius` sẽ nổ gây `damage` + hiệu ứng + `onHit`. | Chủ bẫy thấy viền rõ; đối thủ chỉ thấy mờ nhẹ (`opacity: 0.22`). |
| **SUMMON** | Triệu hồi đệ tại cạnh nhân vật về phía chuột (quá `maxActive` xóa đệ cũ nhất). Đệ tự di chuyển áp sát đối thủ và đánh cận chiến mỗi `1.0s` khi cách dưới `36px`. Đối thủ bắn trúng đệ sẽ trừ máu đệ. | Đa giác nhỏ màu `skill.color` kèm thanh máu mini. |

### 7.3. Hiệu ứng, Dấu ấn & Kẹp trần `SkillCommandAPI`
* **Hiệu ứng:**
  * `KNOCKBACK`: đẩy lùi theo hướng từ tâm chiêu ra ngoài với lực `force` giảm dần trong `0.2s`.
  * `LIFESTEAL`: hồi máu cho chủ chiêu bằng `actualDamageDealt * ratio`.
  * `STUN`: khóa di chuyển & tung chiêu trong `duration` giây; ngay khi hết Stun tự động cấp **2.0 giây miễn choáng** (`stunImmunityTimer`) để chống stun-lock.
  * `SLOW`: giảm tốc chạy theo `(1 - ratio)` trong `duration` giây (không cộng dồn, lấy mức lớn nhất).
* **Kẹp trần `SkillCommandAPI` trong `CommandProcessor.ts`:**
  * `steerTowards(target)` / `steerAngle(deltaRad)`: chỉ chạy trong `onProjectileTick`, kẹp góc cua tối đa `0.12 rad/frame`.
  * `split(count)`: chỉ chạy 1 lần trên mỗi viên đạn (`splitCount === 0`) khi tổng thực thể của người chơi chưa đạt trần `12`. Tách làm 2 (`-25°, +25°`) hoặc 3 (`-30°, 0°, +30°`), chia đều `damage` và nhân `radius` với `0.75`.
  * `addMark(tag, durationSec)`: tối đa 5 tầng/dấu ấn, thời hạn kẹp tối đa `4.0s`.
  * `consumeMark(tag, effect)`: xóa hết `n` tầng dấu ấn để kích `BONUS_DAMAGE` (`n * 5`, tối đa `25`), `PULL` (kéo địch `n * 40px`, tối đa `160px`), hoặc `REDUCE_CD` (giảm hồi tất cả skill `n * 0.4s`, tối đa `1.6s`).
  * `reduceCooldown(slot, sec)`: kẹp `[0, 1.5]` giây, chỉ gọi tối đa 1 lần cho mỗi lượt tung chiêu.
  * `spawnVfx(...)`: kẹp bán kính `[5, 120]`, giới hạn 30 VFX trên sân.
* **Nội tại (`PassiveInput`):** Tự động kích hoạt khi hết `passive.cooldown` theo đúng điều kiện `ON_HIT`, `ON_DAMAGED`, `ON_LOW_HP` (máu dưới 35%), `ON_SKILL_CAST`, hoặc `PERIODIC`.

---

## 8. Triển khai trên 2 máy & Kiểm thử nghiệm thu

### 8.1. Cách chạy cho 2 máy khác nhau
* **Chơi qua mạng LAN (Cùng Wi-Fi/Mạng nội bộ — Nhanh nhất):**
  1. Một máy chạy lệnh `npm run build && npm run start` (Server lắng nghe ở `0.0.0.0:3000`).
  2. Kiểm tra IP LAN của máy chủ (ví dụ `192.168.1.15`).
  3. Máy 1 truy cập `http://192.168.1.15:3000` -> đăng nhập `coder1`.
  4. Máy 2 truy cập `http://192.168.1.15:3000` -> đăng nhập `coder2`.
* **Chơi qua Internet (2 nơi khác nhau):** Deploy cả `server` (phục vụ luôn bản build `client/dist`) lên 1 dịch vụ hỗ trợ WebSocket như **Render**, **Railway**, **Fly.io** hoặc VPS Docker, đặt biến môi trường `CODER1_PASS`, `CODER2_PASS`, `JWT_SECRET`. Hai máy chỉ cần mở cùng 1 đường link HTTPS.

### 8.2. Lộ trình triển khai cho đội IT
1. **Sprint 1 — Nền tảng & Xác thực:** Dựng Monorepo (`shared`, `server`, `client`), đưa `sdk.ts` vào `shared/sdk.ts`, hoàn thiện đăng nhập 2 nick JWT + phân quyền lưu/đọc file `coder1.ts` và `coder2.ts`.
2. **Sprint 2 — Trình biên dịch & Sandbox Server:** Code `FighterCompiler.ts` (`auditFighterSource` + `esbuild`) và `SandboxRunner.ts` (cô lập + timeout). Dựng màn hình `WorkshopLobby` với Monaco Editor có gợi ý kiểu SDK.
3. **Sprint 3 — Engine 60Hz & Đấu tập:** Code toàn bộ `server/src/engine/*` (6 loại chiêu, vật lý 4 cột, CommandProcessor, CPU Watchdog) và luồng `practice:start` với Hình nộm để kiểm tra tất cả chiêu thức.
4. **Sprint 4 — Ghép trận 2 máy & Hoàn thiện:** Hoàn thiện `MatchManager.ts` (Ready, Countdown, Reconnect 15s), `BattleArena.tsx` (WASD + Chuột, nội suy mượt, HUD, Ping, Sudden Death) và `ResultModal.tsx`.

### 8.3. Bộ kịch bản kiểm thử bắt buộc (QA Checklist)
* [ ] **Phân quyền 2 tài khoản:** Đăng nhập `coder1`, dùng Postman/DevTools gửi request giả mạo để đọc hoặc ghi đè `coder2` -> Server bắt buộc từ chối.
* [ ] **Bảo mật thông tin trước trận:** Kiểm tra tab Network (WebSocket/XHR) trên máy `coder1` lúc ở Phòng chờ -> không có bất kỳ dữ liệu nào lộ mã nguồn hay tên chiêu của `coder2`.
* [ ] **Chống F12 sửa máu:** Trên máy `coder1`, dùng Console sửa biến hiển thị HP trên Client -> không làm thay đổi HP thật trên Server và trên màn hình máy `coder2`.
* [ ] **Chống đánh sập Server (Sandbox):** Coder gửi code chứa `process.exit(1)`, `require('fs')`, hoặc `while(true){}` -> Bị `auditFighterSource` chặn ngay lúc lưu; nếu lách bằng vòng lặp `for (let i=0; i<1e9; i++)` trong Hook -> Bị timeout Sandbox ngắt sau 5ms, phạt **Quá tải CPU** (choáng 2s), Server và trận đấu vẫn chạy bình thường.
* [ ] **Chống gian lận chỉ số & Getter:** Gửi `damage: 999`, tổng điểm 120, `iFrameDuration: 5`, hoặc `get damage()` đổi giá trị sau lần đọc đầu -> Bị `defineSkill`/`defineFighter` chặn hoặc đóng băng đúng giá trị hợp lệ.
* [ ] **Đồng bộ 2 máy & Reconnect:** Chơi thật trên 2 máy khác nhau (WASD + Chuột), thử tắt Wi-Fi 1 máy rồi bật lại trong 10 giây -> Trận đấu tạm dừng và tự nối lại đúng vị trí, máu, cooldown.