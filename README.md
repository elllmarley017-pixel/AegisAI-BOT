# Discord AI Bot — 

Chatbot Discord berbasis AI. Bot hanya merespons ketika di-mention (`@AI-Bot <pesan>`), menyimpan konteks percakapan per user + per channel, memecah jawaban panjang ke batas 2.000 karakter Discord, dan menangani seluruh kegagalan API dengan pesan yang aman.

- Runtime: Node.js 18+ (LTS 20/22/24)
- Library: discord.js v14
- HTTP: axios (OpenAI-compatible chat completions)
- Module: CommonJS

---

## 1. Instalasi

```bash
npm install
```

Node.js LTS wajib ≥ 18 (`node -v`).

## 2. Konfigurasi `.env`

Salin contoh lalu isi:

```bash
cp .env.example .env
```

Hanya ada **6 variabel**. Tidak ada knob tuning lain — seluruh perilaku lain melekat pada kode.

| Variabel | Wajib | Keterangan |
|---|---|---|
| `DISCORD_TOKEN` | ✅ | Bot token (Developer Portal → Bot → **Reset Token**), format 3 bagian dipisah titik. |
| `SERVER_ID` | ➖ | ID server/guild target. Dipakai untuk log info guild + presence. |
| `AI_API_KEY` | ✅ | API key . |
| `AI_BASE_URL` | ✅ | `https://example.com/v1/chat/completions` (root URL juga diterima, otomatis dinormalisasi). |
| `AI_MODEL` | ✅ | `deepseek-v4.1-flash-uncensored` |
| `LOG_LEVEL` | ➖ | `debug` / `info` / `warn` / `error` / `silent`. Default `info`. |

> `SERVER_ID` saat ini: `1483208326954356906`

Payload yang dikirim ke AI persis tiga field:

```json
{
  "model": "<AI_MODEL>",
  "messages": [ { "role": "user", "content": "<pesan>" } ],
  "stream": false
}
```

`temperature`, `max_tokens`, dan parameter tuning lain tidak dikirim — nilai default sisi server yang berlaku.

## 3. Menjalankan

```bash
npm install           # dependency (lihat catatan Termux di bawah)
npm run deps          # Termux/Android: pasang dependency ke $HOME/discord-bot-deps
npm start             # produksi
npm run dev           # auto-reload (node --watch)
npm run deploy        # daftarkan ulang slash command manual
npm run selfcheck     # 23 tes unit offline
npm run flowcheck     # 17 skenario alur mentionHandler (mock)
npm run announcecheck # 18 skenario alur announcementHandler (mock)
npm run featurecheck  # 34 check Anti-Link / Voice Status / Auto Voice / slash router
npm run structurecheck # 21 check /rerole + /setup (mock)
npm run aigen         # uji live generator nama AI (tanpa Discord)
npm run check         # keempatnya
npm run guilds        # diagnostik: daftar guild + cek SERVER_ID
npm run rolecheck     # diagnostik: role announcement + permission per channel
npm run voicecheck    # uji live voice: join → Ready → keluar
```

### Catatan dependency (Termux / Android)

Modul native voice (`davey`, wajib untuk DAVE/E2EE) **tidak bisa di-dlopen dari `/sdcard`**. Karena itu dependency dipasang di `$HOME/discord-bot-deps` dan diarahkan lewat `NODE_PATH` oleh `scripts/launch.js`:

```bash
npm run deps   # menyalin package.json ke $HOME/discord-bot-deps lalu npm install di sana
```

Seluruh entry point (`npm start`, `npm run check`, dll) sudah lewat `scripts/launch.js`, jadi tidak perlu setting environment manual. Di VPS/PC biasa, `node_modules` lokal tetap dipakai seperti normal.

## 4. Setup Discord Developer Portal

1. https://discord.com/developers/applications → **New Application**.
2. Tab **Bot** → **Reset Token** → salin ke `DISCORD_TOKEN`.
3. Tab **Bot** → aktifkan **MESSAGE CONTENT INTENT** (wajib; tanpa ini isi pesan tidak terbaca).
4. Tab **OAuth2 → URL Generator** → scope `bot` → permission:
   `View Channels`, `Send Messages`, `Read Message History`, `Embed Links`, `Attach Files`.
5. Buka URL hasil generate, undang bot ke server.
6. `npm start` → console menampilkan `Login sebagai <bot>#xxxx` dan `Model AI: …`.

## 5. Cara Pakai

```
@AI-Bot Halo, siapa kamu?
@AI-Bot Jelaskan JavaScript      ← melanjutkan konteks percakapan sebelumnya
@AI-Bot reset                    ← menghapus konteks user+channel ini
```

- Mention tanpa isi pesan → diabaikan.
- Bot tidak pernah membalas bot lain (termasuk dirinya sendiri) → tidak ada infinite loop.
- Reply-ping ke bot **tidak** memicu respons; harus mention langsung di isi pesan.
- Bisa dipakai di DM (mention `@AI-Bot` tetap diperlukan).

### Role-Based Announcement

```
@AI-Bot #channel <text>
```

Hanya untuk pemegang role **`1483208995031355543`** (saat ini: `HXD Only`). Tanpa role itu → `❌ Akses ditolak.`

Pesan yang dikirim ke channel tujuan:

```
# ANNOUNCEMENT 📢

From: <@&1483208995031355543>

"<text>"

@everyone
```

- `allowedMentions` diset eksplisit: `parse: ['everyone']`, `roles: ['1483208995031355543']`, `users: []` → `@everyone` **benar-benar** terkirim, mention user/role lain di dalam `<text>` tidak ikut ter-ping.
- Bot wajib punya **View Channel**, **Send Messages**, dan **Mention Everyone** di channel tujuan; kalau kurang, bot menyebut permission mana yang hilang dan tidak mengirim apa pun.
- Validasi sebelum kirim: role, teks tidak kosong (maks 1939 karakter — sisa kuota setelah template), channel ada, channel satu server, channel teks, permission bot.
- Perintah ini ditangani **sebelum** handler AI → teks announcement tidak pernah dikirim ke model.
- Balasan konfirmasi (`✅ Announcement terkirim ke #channel`) dikirim di channel asal perintah.

### Anti-Link

```
/antilink channel:#general state:on action:kick exempt_role:@Moderator
```

| Opsi | Wajib | Keterangan |
|---|---|---|
| `channel` | ✅ | Channel yang dipantau |
| `state` | ✅ | `on` / `off` |
| `action` | ➖ | `none` (default) · `kick` · `ban` — aksi moderasi untuk pelanggar |
| `exempt_role` | ➖ | Role yang dikecualikan, ditambahkan ke daftar guild |

- Hanya **Administrator** / **Manage Server** (default permission + validasi ulang di handler).
- Pesan berisi link di channel aktif → **dihapus**, lalu aksi moderasi dijalankan sesuai konfigurasi guild.
- Deteksi: `http(s)://`, `www.`, invite `discord.gg`/`discord.com/invite`, dan domain polos (`example.com/path`). Angka desimal & versi (`1.500.000`, `v1.2.3`) tidak dianggap link.
- Bebas dari Anti-Link: Administrator, Manage Server, Manage Messages, dan role di `exempt_role`.
- Konfigurasi **persisten** di `data/antilink.json` (tulis atomik tmp+rename, file rusak dipindah ke `.corrupt`) → aman saat restart.
- Bot butuh **Manage Messages** (hapus), **Kick Members** / **Ban Members** (aksi), dan role bot harus lebih tinggi dari target.

### Voice Status

```
/voicestatus channel:🔊-lobby text:Mabar malam ini jam 21:00
```

- Memakai endpoint **Voice Channel Status** (`PUT /channels/{id}/voice-status`) — bukan mengganti nama channel.
- Syarat: voice channel **berisi minimal 1 pengguna**. Bila kosong → embed `⚠️ Status belum dapat diperbarui` dan tidak ada request ke Discord.
- Teks maksimum 500 karakter; kosong ditolak.
- Izin: Administrator / Manage Channels / Manage Guild / Set Voice Channel Status.
- Error 403 → pesan izin, 429 → pesan rate limit, 404 → channel tidak dapat diakses.

### Auto Voice

```
/onvoice channel:🔊-lobby
```

- Bot bergabung dan bertahan **24 jam** (timer internal), lalu keluar otomatis + notifikasi.
- **Tidak ada reconnect otomatis**: bila terputus/dikeluarkan, koneksi di-destroy dan sesi dianggap selesai.
- Notifikasi embed dikirim saat berhasil bergabung (channel asal perintah) dan saat terputus; notice terputus auto-delete 15 detik.
- `connection.on('error')` selalu terpasang → error voice tidak pernah jadi uncaught event yang mematikan proses.
- Izin: Administrator / Manage Channels / Manage Guild / Move Members; bot butuh **View Channel**, **Connect**, **Speak** di channel tujuan.

### /rerole

```
/rerole type:gamer emoji:on all:true
/rerole type:elegant emoji:off role:@Member
```

| Opsi | Wajib | Keterangan |
|---|---|---|
| `type` | ✅ | `elegant` · `gamer` · `coding` |
| `emoji` | ✅ | `on` / `off` |
| `role` | ➖ | Role tertentu yang diubah |
| `all` | ➖ | `true` = seluruh role yang bisa diedit bot |

- Izin: **Manage Roles** / Administrator; bot wajib punya **Manage Roles**.
- Tidak pernah membuat role baru — hanya `role.setName()`.
- Dilewati otomatis: `@everyone`, role terkelola (bot/integrasi), dan role yang posisinya **di atas** role bot.
- Nama sepenuhnya dari AI (JSON `{"roles":[{"id","name"}]}`), lalu disanitasi: maks 100 karakter, tanpa newline, `everyone`/`here` ditolak, duplikat diberi akhiran angka.
- Progress embed tiap ±2,5 detik; hasil akhir: berhasil / dilewati / gagal beserta daftar perubahan.
- Batas 60 role per eksekusi; jeda 250 ms antar `setName`; 429 di-retry dengan `Retry-After`.

### /setup

```
/setup option:new type:gamer emoji:on
/setup option:all type:elegant emoji:off
```

| Opsi | Wajib | Keterangan |
|---|---|---|
| `option` | ✅ | `new` = tambah channel yang kurang · `all` = rapikan nama channel |
| `type` | ✅ | `elegant` · `gamer` · `coding` |
| `emoji` | ✅ | `on` / `off` |

**Format nama (berlaku untuk `option:new` dan `option:all`)**

| `emoji` | Hasil |
|---|---|
| `on` | `📢┃announcements` — emoji + pemisah `┃` (U+2503) + nama polos |
| `off` | `announcements` — tanpa emoji, tanpa pemisah |

- AI mengembalikan `name` (polos, tanpa emoji) dan `emoji` (satu emoji sesuai fungsi channel) sebagai field terpisah; bot yang merakit `<emoji>┃<nama>` — jadi pemisah selalu konsisten, tidak bergantung pada kepatuhan model.
- Bila `emoji:on` tapi AI tidak menyertakan emoji, bot memakai cadangan per tipe: text 💬 · voice 🔊 · category 📁 · forum 🗂️ · announcement 📢.
- Bila `emoji:off`, emoji apa pun yang ikut tertulis di `name` dari AI dibuang.
- Panjang total dijaga ≤ 100 karakter (nama dipotong dulu, emoji + `┃` tetap utuh).

**option:new**
- AI menerima daftar channel + kategori yang ada, jumlah anggota & role → mengembalikan `{name, emoji, type, category, topic}` (maks 8, dipotong ke 10 di bot).
- Dedupe dua lapis: nama identik **dan** fungsi sama (nama yang saling memuat, mis. `rules` vs `rules-info`) → dilewati.
- Kategori dibuat lebih dulu, lalu channel masuk ke parent-nya. `topic` hanya dipasang di channel teks/announcement/forum.
- Tipe yang didukung: `text`, `voice`, `category`, `forum`, `announcement`.

**option:all**
- Hanya `channel.setName()` pada channel non-kategori. Kategori, role, dan pengaturan server **tidak disentuh**; tidak ada channel baru.
- Nama dinormalisasi sesuai tipe: channel teks → lowercase + `-`, voice/forum → boleh spasi & huruf besar.

Keduanya: izin **Manage Channels** / **Manage Server** / Administrator, bot wajib **Manage Channels**; jeda 250 ms antar operasi; 429 di-retry otomatis; respons 403/404 dicatat di kolom *Gagal* pada embed hasil.

## 6. Perilaku Teknis

**Konteks** (`src/services/contextStore.js`)
- Kunci `userId:channelId` → percakapan tidak pernah tercampur antar user/channel.
- Disimpan sebagai pasangan `user`/`assistant`, selalu dimulai dari role `user`.
- Riwayat yang dikirim balik sebagai konteks: 12 pesan terakhir (6 pasangan).
- Konteks idle 30 menit dianggap selesai dan dibuang; sweeper berjalan tiap 5 menit.
- Maksimum 500 konteks aktif bersamaan; yang terlama di-evict lebih dulu.
- Konteks hanya disimpan bila request AI sukses (tidak ada riwayat setengah jadi).

**Respons** (`src/handlers/mentionHandler.js`, `src/utils/messageSplitter.js`)
- Placeholder `Thinking...` dikirim sebagai *reply* ke pesan user, lalu **diedit** menjadi chunk pertama → satu pesan, tanpa spam.
- Respons > 2.000 karakter dipecah pada batas paragraf → baris → spasi. Blok kode yang terpotong **ditutup lalu dibuka ulang** dengan bahasa yang sama, jadi Markdown tetap valid di setiap pesan.
- Format Markdown Discord dipertahankan; respons kosong tidak pernah dikirim.
- Output disanitasi: `@everyone` / `@here` / `<@id>` / `<@&id>` dinetralkan dengan zero-width space, plus `allowedMentions: { parse: [] }` di setiap kiriman (dua lapis).

**Rate limit & validasi** (`src/utils/rateLimiter.js`)
- Sliding window per user: 6 permintaan per 60 detik — balasan berisi sisa detik tunggu.
- Input dicek: mention kosong, kepanjangan (batas pesan Discord 2.000 karakter), izin channel, tipe channel.

## 7. Penanganan Error

| Kondisi | Kode internal | Pesan ke pengguna |
|---|---|---|
| API key salah/ditolak (401/403) | `AUTH_FAILED` | `API key AI ditolak (HTTP 401). Periksa AI_API_KEY di .env.` |
| Timeout | `TIMEOUT` | `Permintaan ke API AI timeout. Coba lagi sebentar.` |
| Server API down (5xx) | `SERVER_ERROR` | `Server API AI sedang tidak tersedia (HTTP 503)…` |
| Rate limit API (429) | `RATE_LIMITED` | `Rate limit API AI tercapai (HTTP 429). Coba lagi dalam ~Ns.` |
| Respons kosong | `EMPTY_RESPONSE` | `AI mengembalikan respons kosong.` |
| Struktur/JSON rusak | `INVALID_RESPONSE` | `Respons API AI tidak valid (bukan objek JSON).` |
| Endpoint/model salah (404) | `NOT_FOUND` | `Endpoint atau model AI tidak ditemukan…` |
| Jaringan mati | `NETWORK` | `Tidak dapat terhubung ke server API AI…` |
| Bot tanpa izin kirim (50013) | — | `Bot tidak punya izin mengirim pesan di channel ini.` |
| Pesan asli dihapus (10008) | — | hanya di-log, tidak ada balasan |
| Koneksi Discord putus | — | log `shard N terputus`, reconnect otomatis |
| Token dicabut | — | log + exit kode 1 |

Setiap panggilan AI adalah satu request (tanpa retry otomatis); kegagalan langsung dipetakan ke pesan di atas.

## 8. Keamanan

- Seluruh kredensial hanya di `.env`; `.env` masuk `.gitignore`.
- Logger meredaksi otomatis: token, API key, header `Authorization`, pola `cai_*`, dan field bernama `*token*/*key*/*secret*/*password*`.
- API key tidak pernah masuk `Error.message`, log, atau pesan Discord — hanya `detail` internal (dipotong 300 karakter) yang tetap diredaksi.
- Validasi startup menolak token berbentuk Snowflake ID (Client ID) sebelum bot mencoba login.
- `uncaughtException` / `unhandledRejection` di-log; shutdown SIGINT/SIGTERM menutup koneksi dengan rapi.

## 9. Struktur Proyek

```
discord-ai-bot/
├── src/
│   ├── commands/
│   │   ├── antilink.js         # /antilink
│   │   ├── voicestatus.js      # /voicestatus
│   │   ├── onvoice.js          # /onvoice
│   │   ├── rerole.js           # /rerole
│   │   └── setup.js            # /setup
│   ├── handlers/
│   │   ├── mentionHandler.js      # validasi mention, rate limit, alur respons AI
│   │   ├── announcementHandler.js # perintah `@bot #channel <text>` + cek role
│   │   ├── antiLinkHandler.js     # hook messageCreate: hapus link + aksi moderasi
│   │   └── slashCommandHandler.js # loader + router interactionCreate
│   ├── services/
│   │   ├── aiService.js        # klien  + mapping error
│   │   ├── contextStore.js     # riwayat per user+channel, TTL, eviction
│   │   ├── antiLinkStore.js    # konfigurasi Anti-Link persisten (JSON)
│   │   ├── voiceManager.js     # sesi voice 24 jam, tanpa auto-reconnect
│   │   └── aiNameGenerator.js  # prompt + sanitasi nama role/channel dari AI
│   ├── utils/
│   │   ├── messageSplitter.js  # pemecah 2000 char, fence-aware
│   │   ├── rateLimiter.js      # sliding window per user
│   │   ├── mention.js          # hasMention / stripMention / SAFE_MENTIONS
│   │   ├── sanitize.js         # netralisasi mention/karakter kontrol
│   │   ├── embeds.js           # ok/error/info/warn embed
│   │   ├── aiJson.js           # ekstraksi JSON dari balasan AI
│   │   ├── retry.js            # retry 429 + Retry-After
│   │   └── logger.js           # log + redaksi kredensial
│   └── index.js                # config, client, event, shutdown
├── data/
│   └── antilink.json           # konfigurasi Anti-Link (runtime, tidak di-commit)
├── scripts/
│   ├── launch.js               # bootstrap NODE_PATH + entry point
│   ├── installDeps.js          # npm run deps (Termux)
│   ├── deployCommands.js       # npm run deploy
│   ├── selfcheck.js            # 23 tes unit offline
│   ├── flowCheck.js            # 17 skenario alur mentionHandler (mock)
│   ├── announceCheck.js        # 18 skenario alur announcementHandler (mock)
│   ├── featureCheck.js         # 34 check fitur baru (mock)
│   ├── structureCheck.js       # 21 check /rerole + /setup (mock)
│   ├── aiGenTest.js            # uji live generator nama AI
│   ├── voicecheck.js           # uji live voice
│   ├── guilds.js               # diagnostik guild + cek SERVER_ID
│   └── rolecheck.js            # diagnostik role announcement + permission channel
├── .env                        # kredensial (tidak di-commit)
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## 10. Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| `DISCORD_TOKEN berisi Snowflake ID (Client ID)` | Yang dipasang adalah Application/Client ID, bukan token. Developer Portal → Bot → Reset Token. |
| `An invalid token was provided` | Token sudah di-reset / tersalin sebagian. Generate ulang dan tempel utuh. |
| Bot online tapi diam saat di-mention | **MESSAGE CONTENT INTENT** belum aktif, atau channel tidak memberi `View Channels` + `Send Messages` + `Read Message History`. |
| `Konfigurasi tidak valid: AI_BASE_URL…` | Harus `http(s)://…` — format salah akan ditolak sebelum login. |
| `API key AI ditolak (HTTP 401)` | `AI_API_KEY` salah/kadaluarsa. Cek juga kuota akun . |
| `Rate limit API AI tercapai (HTTP 429)` | Kuota sisi  habis. Tunggu sesuai angka di pesan, lalu kirim ulang. |
| Konteks terasa "lupa" | Riwayat > 12 pesan, atau idle > 30 menit. Kirim ulang konteks yang relevan. |
| `/antilink` → `❌ Akses ditolak` | Butuh Administrator / Manage Server. |
| Link tidak terhapus | Channel belum `on`, atau pengirim punya Manage Messages / role exempt, atau bot tidak punya **Manage Messages**. |
| Kick/Ban tidak jalan | Posisi role bot harus **di atas** target; bot butuh Kick/Ban Members. |
| `/onvoice` → `Gagal tersambung` / close code 4017 | Server memakai voice gateway DAVE (v8). Butuh `@discordjs/voice` ≥ 0.19 + `davey`. Di Termux jalankan `npm run deps` (davey tidak bisa dlopen dari `/sdcard`). |
| Voice join lalu langsung keluar | Bot terputus/dikeluarkan; memang tidak ada reconnect otomatis — jalankan `/onvoice` lagi. |
| `/rerole` gagal di sebagian role | Posisi role bot harus di atas role target; role terkelola (bot/integrasi) tidak bisa diubah. |
| `/rerole` / `/setup` → `AI tidak mengembalikan JSON yang valid` | Model membalas di luar format; ulangi perintah. Prompt memaksa JSON-only, tapi model bisa meleset sesekali. |
| `/setup new` tidak membuat apa pun | Semua rekomendasi AI terdeteksi duplikat, atau `option` bukan `new`. Cek embed *Dilewati*. |
| `/voicestatus` → belum dapat diperbarui | Voice channel kosong. Harus ada minimal 1 pengguna. |
| `SERVER_ID … tidak ditemukan di cache guild` | Bot belum diundang ke server itu, atau ID salah. Jalankan `npm run guilds`. |
| Announcement → `❌ Akses ditolak` | Pengguna tidak punya role `1483208995031355543`. Cek `npm run rolecheck`. |
| Announcement → `❌ Bot tidak punya permission…` | Beri bot `View Channel` + `Send Messages` + `Mention Everyone` di channel tujuan. |
| Announcement terkirim tapi tanpa ping | Bot butuh `Mention Everyone` **di channel itu** (bukan hanya di guild). |

## 11. Dependensi

```json
{
  "discord.js": "^14.16.3",
  "axios": "^1.7.7",
  "dotenv": "^16.4.5"
}
```
