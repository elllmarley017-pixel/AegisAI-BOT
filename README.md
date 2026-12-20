<div align="center">

<img width="120" height="120" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
<rect width="120" height="120" rx="28" fill="url(#aegis_grad)"/>
<path d="M60 22L92 36V58C92 79.5 78.5 95 60 102C41.5 95 28 79.5 28 58V36L60 22Z" stroke="white" stroke-width="4" fill="white" fill-opacity="0.08"/>
<path d="M60 40L46 58L54 58L52 80L74 54L65 54L68 40Z" fill="white"/>
<defs>
<linearGradient id="aegis_grad" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
<stop stop-color="#6366F1"/>
<stop offset="1" stop-color="#8B5CF6"/>
</linearGradient>
</defs>
</svg>

# Aegis AI Bot

**An AI-powered Discord chatbot with per-user/per-channel context, safe error handling, and a full moderation & automation toolkit.**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.js.org/)
[![License](https://img.shields.io/badge/License-MIT-informational?style=for-the-badge)](#)
[![Module](https://img.shields.io/badge/Module-CommonJS-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](#)

<p>
  <a href="#-installation">Installation</a> •
  <a href="#-configuration">Configuration</a> •
  <a href="#-usage">Usage</a> •
  <a href="#-features">Features</a> •
  <a href="#-project-structure">Structure</a> •
  <a href="#-developer-info">Developer</a>
</p>

</div>

<br>

---

## 📖 Overview

**Aegis AI Bot** is a Discord chatbot powered by an OpenAI-compatible AI backend. It responds only when mentioned (`@AI-Bot <message>`), keeps isolated conversation context per user **and** channel, automatically splits long replies to fit Discord's 2,000-character limit, and gracefully handles every API failure mode with safe, user-facing messages.

Beyond chat, it ships with a full suite of **moderation and server-automation** slash commands — Anti-Link protection, voice status broadcasting, 24-hour auto-voice sessions, AI-generated role/channel renaming, and role-gated announcements.

<table>
<tr>
<td width="33%" valign="top">

### 🧠 Smart Context
Per-user + per-channel memory, 12-message rolling history, 30-minute idle expiry, 500 concurrent context cap.

</td>
<td width="33%" valign="top">

### 🛡️ Moderation Suite
Anti-Link detection with kick/ban actions, exempt roles, and persistent JSON-backed configuration.

</td>
<td width="33%" valign="top">

### 🎙️ Voice Automation
24-hour auto-voice sessions, live voice channel status updates, and clean disconnect handling.

</td>
</tr>
</table>

---

## ✨ Features

| Capability | Description |
|---|---|
| 💬 **AI Chat** | Mention-triggered replies with persistent per-user/per-channel conversation context |
| 📢 **Role-Gated Announcements** | `@AI-Bot #channel <text>` broadcasts to any channel, restricted to a specific role |
| 🔗 **Anti-Link** | Detects & removes links, with configurable kick/ban enforcement and exempt roles |
| 🔊 **Voice Status** | Updates a voice channel's live status via Discord's native Voice Channel Status API |
| 🎧 **Auto Voice** | Bot joins and holds a voice channel for 24 hours, then exits automatically |
| 🏷️ **AI Re-Role** | Bulk-renames server roles using AI-generated names, with safe sanitization |
| 🏗️ **AI Server Setup** | Generates missing channels or normalizes existing channel names via AI |
| 🧵 **Smart Message Splitting** | Fence-aware splitting keeps Markdown and code blocks valid across message boundaries |
| 🔐 **Credential Redaction** | Tokens, keys, and secrets are never logged or echoed back to Discord |

---

## 🧰 Tech Stack

<div align="center">

| Component | Technology |
|:---:|:---:|
| Runtime | Node.js 18+ (LTS 20 / 22 / 24) |
| Discord Library | discord.js v14 |
| HTTP Client | axios (OpenAI-compatible chat completions) |
| Module System | CommonJS |

</div>

---

## 🚀 Installation

```bash
git clone https://github.com/elllmarley017-pixel/AegisAI-BOT.git
cd AegisAI-BOT
npm install
```

> Requires Node.js LTS ≥ 18 — verify with `node -v`.

---

## ⚙️ Configuration

Copy the example environment file and fill it in:

```bash
cp .env.example .env
```

Only **6 variables** exist — there are no other tuning knobs; all remaining behavior is hardcoded.

| Variable | Required | Description |
|---|:---:|---|
| `DISCORD_TOKEN` | ✅ | Bot token (Developer Portal → Bot → **Reset Token**), dot-separated 3-part format |
| `SERVER_ID` | ➖ | Target server/guild ID — used for guild info logging + presence |
| `AI_API_KEY` | ✅ | API key for the AI backend |
| `AI_BASE_URL` | ✅ | `https://example.com/v1/chat/completions` (a root URL is also accepted and auto-normalized) |
| `AI_MODEL` | ✅ | e.g. `deepseek-v4.1-flash-uncensored` |
| `LOG_LEVEL` | ➖ | `debug` / `info` / `warn` / `error` / `silent` — defaults to `info` |

> Current `SERVER_ID`: `1483208326954356906`

The payload sent to the AI backend contains exactly three fields:

```json
{
  "model": "<AI_MODEL>",
  "messages": [ { "role": "user", "content": "<message>" } ],
  "stream": false
}
```

> `temperature`, `max_tokens`, and other tuning parameters are **not** sent — server-side defaults apply.

---

## 🏃 Running the Bot

```bash
npm install           # install dependencies (see Termux note below)
npm run deps          # Termux/Android: install dependencies into $HOME/discord-bot-deps
npm start             # production
npm run dev           # auto-reload (node --watch)
npm run deploy        # manually re-register slash commands
npm run selfcheck     # 23 offline unit tests
npm run flowcheck     # 17 mentionHandler flow scenarios (mocked)
npm run announcecheck # 18 announcementHandler flow scenarios (mocked)
npm run featurecheck  # 34 checks: Anti-Link / Voice Status / Auto Voice / slash router
npm run structurecheck# 21 checks: /rerole + /setup (mocked)
npm run aigen         # live test of the AI name generator (no Discord)
npm run check         # runs all four check suites above
npm run guilds        # diagnostic: list guilds + verify SERVER_ID
npm run rolecheck     # diagnostic: announcement role + per-channel permissions
npm run voicecheck    # live voice test: join → Ready → leave
```

### 📱 Dependency Notes (Termux / Android)

The native voice module (`davey`, required for DAVE/E2EE) **cannot be `dlopen`'d from `/sdcard`**. Dependencies are therefore installed into `$HOME/discord-bot-deps` and resolved via `NODE_PATH` through `scripts/launch.js`:

```bash
npm run deps   # copies package.json to $HOME/discord-bot-deps and runs npm install there
```

Every entry point (`npm start`, `npm run check`, etc.) already routes through `scripts/launch.js`, so no manual environment setup is needed. On a regular VPS/PC, the local `node_modules` is used normally.

---

## 🔑 Discord Developer Portal Setup

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**.
2. **Bot** tab → **Reset Token** → copy into `DISCORD_TOKEN`.
3. **Bot** tab → enable **MESSAGE CONTENT INTENT** (required — without it, message content cannot be read).
4. **OAuth2 → URL Generator** → scope `bot` → permissions:
   `View Channels`, `Send Messages`, `Read Message History`, `Embed Links`, `Attach Files`.
5. Open the generated URL and invite the bot to your server.
6. Run `npm start` → console will print `Logged in as <bot>#xxxx` and `AI Model: …`.

---

## 💬 Usage

```
@AI-Bot Hello, who are you?
@AI-Bot Explain JavaScript        ← continues the previous conversation context
@AI-Bot reset                     ← clears context for this user+channel
```

- A mention with no message content is ignored.
- The bot never replies to other bots (including itself) — no infinite loops.
- A reply-ping to the bot does **not** trigger a response; it must be mentioned directly in the message body.
- Works in DMs as well (mentioning `@AI-Bot` is still required).

### 📢 Role-Based Announcement

```
@AI-Bot #channel <text>
```

Restricted to holders of role **`1483208995031355543`** (currently: `HXD Only`). Without this role → `❌ Access denied.`

Message sent to the target channel:

```
# ANNOUNCEMENT 📢

From: <@&1483208995031355543>

"<text>"

@everyone
```

- `allowedMentions` is explicitly set: `parse: ['everyone']`, `roles: ['1483208995031355543']`, `users: []` → `@everyone` is **actually** delivered, while any user/role mentions inside `<text>` are not pinged.
- The bot must have **View Channel**, **Send Messages**, and **Mention Everyone** in the target channel; if missing, the bot names the missing permission and sends nothing.
- Pre-send validation: role check, non-empty text (max 1,939 characters — remaining quota after the template), channel exists, channel is in the same guild, channel is text-based, bot permissions.
- This command is handled **before** the AI handler — announcement text is never sent to the model.
- A confirmation reply (`✅ Announcement sent to #channel`) is posted in the originating channel.

### 🔗 Anti-Link

```
/antilink channel:#general state:on action:kick exempt_role:@Moderator
```

| Option | Required | Description |
|---|:---:|---|
| `channel` | ✅ | Channel to monitor |
| `state` | ✅ | `on` / `off` |
| `action` | ➖ | `none` (default) · `kick` · `ban` — moderation action for violators |
| `exempt_role` | ➖ | Role to exempt, added to the guild's exempt list |

- Restricted to **Administrator** / **Manage Server** (default permission + re-validated in the handler).
- Messages containing links in a monitored channel are **deleted**, then the configured moderation action is applied.
- Detection covers: `http(s)://`, `www.`, invite links (`discord.gg`/`discord.com/invite`), and plain domains (`example.com/path`). Decimal numbers and version strings (`1.500.000`, `v1.2.3`) are not treated as links.
- Exempt from Anti-Link: Administrator, Manage Server, Manage Messages, and any role in `exempt_role`.
- Configuration is **persisted** in `data/antilink.json` (atomic write via tmp+rename; a corrupted file is moved to `.corrupt`) — safe across restarts.
- The bot needs **Manage Messages** (to delete), **Kick Members** / **Ban Members** (for actions), and its role must be positioned above the target's.

### 🔊 Voice Status

```
/voicestatus channel:🔊-lobby text:Game night at 9 PM
```

- Uses Discord's native **Voice Channel Status** endpoint (`PUT /channels/{id}/voice-status`) — it does not rename the channel.
- Requirement: the voice channel must contain **at least 1 user**. If empty → an `⚠️ Status could not be updated` embed is shown and no request is sent to Discord.
- Text is capped at 500 characters; empty text is rejected.
- Permissions: Administrator / Manage Channels / Manage Guild / Set Voice Channel Status.
- Error handling: `403` → permission message, `429` → rate-limit message, `404` → channel inaccessible.

### 🎧 Auto Voice

```
/onvoice channel:🔊-lobby
```

- The bot joins and stays connected for **24 hours** (internal timer), then automatically leaves and notifies.
- **No automatic reconnect**: if disconnected or removed, the connection is destroyed and the session is considered complete.
- An embed notification is sent on successful join (in the originating channel) and on disconnect; the disconnect notice auto-deletes after 15 seconds.
- `connection.on('error')` is always attached — voice errors never become an uncaught event that crashes the process.
- Permissions: Administrator / Manage Channels / Manage Guild / Move Members; the bot needs **View Channel**, **Connect**, **Speak** in the target channel.

### 🏷️ /rerole

```
/rerole type:gamer emoji:on all:true
/rerole type:elegant emoji:off role:@Member
```

| Option | Required | Description |
|---|:---:|---|
| `type` | ✅ | `elegant` · `gamer` · `coding` |
| `emoji` | ✅ | `on` / `off` |
| `role` | ➖ | A specific role to rename |
| `all` | ➖ | `true` = every role editable by the bot |

- Permissions: **Manage Roles** / Administrator; the bot needs **Manage Roles**.
- Never creates new roles — only calls `role.setName()`.
- Automatically skipped: `@everyone`, managed roles (bot/integration), and roles positioned **above** the bot's own role.
- Names are fully AI-generated (JSON `{"roles":[{"id","name"}]}`), then sanitized: max 100 characters, no newlines, `everyone`/`here` rejected, duplicates get a numeric suffix.
- Progress embed updates roughly every 2.5 seconds; final result lists succeeded / skipped / failed changes.
- Limits: 60 roles per execution; 250ms delay between `setName` calls; `429` responses are retried using `Retry-After`.

### 🏗️ /setup

```
/setup option:new type:gamer emoji:on
/setup option:all type:elegant emoji:off
```

| Option | Required | Description |
|---|:---:|---|
| `option` | ✅ | `new` = add missing channels · `all` = normalize existing channel names |
| `type` | ✅ | `elegant` · `gamer` · `coding` |
| `emoji` | ✅ | `on` / `off` |

**Naming format (applies to both `option:new` and `option:all`)**

| `emoji` | Result |
|---|---|
| `on` | `📢┃announcements` — emoji + `┃` separator (U+2503) + plain name |
| `off` | `announcements` — no emoji, no separator |

- The AI returns `name` (plain, no emoji) and `emoji` (one emoji matching the channel's function) as separate fields; the bot assembles `<emoji>┃<name>` itself — so the separator is always consistent, independent of model compliance.
- If `emoji:on` but the AI omits an emoji, a per-type fallback is used: text 💬 · voice 🔊 · category 📁 · forum 🗂️ · announcement 📢.
- If `emoji:off`, any emoji the AI includes in `name` is stripped out.
- Total length is kept ≤ 100 characters (the name is truncated first; the emoji + `┃` are always preserved intact).

**option:new**
- The AI receives the existing channel/category list, member count, and roles → returns `{name, emoji, type, category, topic}` (max 8, capped to 10 by the bot).
- Two-layer deduplication: identical name **and** matching function (names that contain one another, e.g. `rules` vs `rules-info`) are skipped.
- Categories are created first, then channels are placed under their parent. `topic` is only applied to text/announcement/forum channels.
- Supported types: `text`, `voice`, `category`, `forum`, `announcement`.

**option:all**
- Only calls `channel.setName()` on non-category channels. Categories, roles, and server settings are **untouched**; no new channels are created.
- Names are normalized by type: text channels → lowercase + `-`; voice/forum channels → spaces and uppercase letters allowed.

Both subcommands require **Manage Channels** / **Manage Server** / Administrator permission, and the bot needs **Manage Channels**; there's a 250ms delay between operations, `429` responses are retried automatically, and `403`/`404` responses are logged in the result embed's *Failed* column.

---

## 🔬 Technical Behavior

### Context Management
<sub>`src/services/contextStore.js`</sub>

- Keyed by `userId:channelId` — conversations never mix across users or channels.
- Stored as `user`/`assistant` pairs, always starting from the `user` role.
- History returned as context: the last 12 messages (6 pairs).
- A context idle for 30 minutes is considered finished and discarded; a sweeper runs every 5 minutes.
- Maximum of 500 concurrent active contexts; the oldest is evicted first.
- Context is only saved when the AI request succeeds (no half-finished history is ever stored).

### Response Handling
<sub>`src/handlers/mentionHandler.js`, `src/utils/messageSplitter.js`</sub>

- A `Thinking...` placeholder is sent as a *reply* to the user's message, then **edited** into the first chunk → a single message, no spam.
- Responses over 2,000 characters are split at paragraph → line → space boundaries. A code block that gets cut is **closed and reopened** with the same language, so Markdown stays valid in every message.
- Discord Markdown formatting is preserved; empty responses are never sent.
- Output is sanitized: `@everyone` / `@here` / `<@id>` / `<@&id>` are neutralized with a zero-width space, plus `allowedMentions: { parse: [] }` on every send (double-layered protection).

### Rate Limiting & Validation
<sub>`src/utils/rateLimiter.js`</sub>

- Sliding window per user: 6 requests per 60 seconds — the reply states the remaining wait time in seconds.
- Input checks: empty mention, message too long (Discord's 2,000-character limit), channel permissions, channel type.

---

## 🧯 Error Handling

| Condition | Internal Code | User-Facing Message |
|---|---|---|
| Invalid/rejected API key (401/403) | `AUTH_FAILED` | `AI API key rejected (HTTP 401). Check AI_API_KEY in .env.` |
| Timeout | `TIMEOUT` | `Request to the AI API timed out. Try again shortly.` |
| API server down (5xx) | `SERVER_ERROR` | `The AI API server is currently unavailable (HTTP 503)…` |
| API rate limited (429) | `RATE_LIMITED` | `AI API rate limit reached (HTTP 429). Try again in ~Ns.` |
| Empty response | `EMPTY_RESPONSE` | `The AI returned an empty response.` |
| Broken structure/JSON | `INVALID_RESPONSE` | `Invalid AI API response (not a JSON object).` |
| Wrong endpoint/model (404) | `NOT_FOUND` | `AI endpoint or model not found…` |
| Network down | `NETWORK` | `Unable to connect to the AI API server…` |
| Bot lacks send permission (50013) | — | `The bot does not have permission to send messages in this channel.` |
| Original message deleted (10008) | — | logged only, no reply sent |
| Discord connection dropped | — | logs `shard N disconnected`, auto-reconnects |
| Token revoked | — | logs + exits with code 1 |

> Every AI call is a single request (no automatic retry); failures are mapped directly to the messages above.

---

## 🔐 Security

- All credentials live only in `.env`; `.env` is included in `.gitignore`.
- The logger automatically redacts: tokens, API keys, the `Authorization` header, the `cai_*` pattern, and any field named `*token*/*key*/*secret*/*password*`.
- The API key is never exposed in `Error.message`, logs, or Discord messages — only an internal `detail` field (truncated to 300 characters) is used, and it remains redacted.
- Startup validation rejects a token that looks like a Snowflake ID (Client ID) before the bot attempts to log in.
- `uncaughtException` / `unhandledRejection` are logged; SIGINT/SIGTERM shutdown closes connections cleanly.

---

## 📁 Project Structure

```
discord-ai-bot/
├── src/
│   ├── commands/
│   │   ├── antilink.js          # /antilink
│   │   ├── voicestatus.js       # /voicestatus
│   │   ├── onvoice.js           # /onvoice
│   │   ├── rerole.js            # /rerole
│   │   └── setup.js             # /setup
│   ├── handlers/
│   │   ├── mentionHandler.js       # mention validation, rate limiting, AI response flow
│   │   ├── announcementHandler.js  # `@bot #channel <text>` command + role check
│   │   ├── antiLinkHandler.js      # messageCreate hook: link removal + moderation action
│   │   └── slashCommandHandler.js  # loader + interactionCreate router
│   ├── services/
│   │   ├── aiService.js         # AI client + error mapping
│   │   ├── contextStore.js      # per user+channel history, TTL, eviction
│   │   ├── antiLinkStore.js     # persistent Anti-Link configuration (JSON)
│   │   ├── voiceManager.js      # 24-hour voice sessions, no auto-reconnect
│   │   └── aiNameGenerator.js   # prompt + sanitization for AI-generated role/channel names
│   ├── utils/
│   │   ├── messageSplitter.js   # 2000-char splitter, fence-aware
│   │   ├── rateLimiter.js       # sliding window per user
│   │   ├── mention.js           # hasMention / stripMention / SAFE_MENTIONS
│   │   ├── sanitize.js          # mention/control-character neutralization
│   │   ├── embeds.js            # ok/error/info/warn embed builders
│   │   ├── aiJson.js            # JSON extraction from AI replies
│   │   ├── retry.js             # 429 + Retry-After retry logic
│   │   └── logger.js            # logging + credential redaction
│   └── index.js                 # config, client, events, shutdown
├── data/
│   └── antilink.json            # Anti-Link configuration (runtime, not committed)
├── scripts/
│   ├── launch.js                # NODE_PATH bootstrap + entry point
│   ├── installDeps.js           # npm run deps (Termux)
│   ├── deployCommands.js        # npm run deploy
│   ├── selfcheck.js             # 23 offline unit tests
│   ├── flowCheck.js             # 17 mentionHandler flow scenarios (mocked)
│   ├── announceCheck.js         # 18 announcementHandler flow scenarios (mocked)
│   ├── featureCheck.js          # 34 feature checks (mocked)
│   ├── structureCheck.js        # 21 checks for /rerole + /setup (mocked)
│   ├── aiGenTest.js             # live AI name-generator test
│   ├── voicecheck.js            # live voice test
│   ├── guilds.js                # guild diagnostics + SERVER_ID check
│   └── rolecheck.js             # announcement role + channel permission diagnostics
├── .env                         # credentials (not committed)
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## 🩺 Troubleshooting

| Symptom | Cause & Solution |
|---|---|
| `DISCORD_TOKEN contains a Snowflake ID (Client ID)` | You've set the Application/Client ID instead of a token. Developer Portal → Bot → Reset Token. |
| `An invalid token was provided` | Token was regenerated or copied incompletely. Generate a new one and paste it in full. |
| Bot is online but silent when mentioned | **MESSAGE CONTENT INTENT** isn't enabled, or the channel lacks `View Channels` + `Send Messages` + `Read Message History`. |
| `Invalid configuration: AI_BASE_URL…` | Must start with `http(s)://` — an incorrect format is rejected before login. |
| `AI API key rejected (HTTP 401)` | `AI_API_KEY` is wrong or expired. Also check your account quota. |
| `AI API rate limit reached (HTTP 429)` | Provider-side quota exhausted. Wait for the stated time, then resend. |
| Context seems to "forget" | History exceeds 12 messages, or idle time exceeded 30 minutes. Resend the relevant context. |
| `/antilink` → `❌ Access denied` | Requires Administrator / Manage Server. |
| Links aren't being removed | Channel isn't set to `on`, the sender has Manage Messages / an exempt role, or the bot lacks **Manage Messages**. |
| Kick/Ban isn't working | The bot's role must be positioned **above** the target; the bot needs Kick/Ban Members. |
| `/onvoice` → `Failed to connect` / close code 4017 | The server uses DAVE voice gateway (v8). Requires `@discordjs/voice` ≥ 0.19 + `davey`. On Termux, run `npm run deps` (davey can't be dlopen'd from `/sdcard`). |
| Voice joins then immediately leaves | Bot was disconnected/removed; there is no auto-reconnect by design — run `/onvoice` again. |
| `/rerole` fails on some roles | The bot's role must be above the target role; managed roles (bot/integration) cannot be edited. |
| `/rerole` / `/setup` → `AI did not return valid JSON` | The model replied outside the expected format; retry the command. The prompt enforces JSON-only output, but the model can occasionally deviate. |
| `/setup new` creates nothing | All AI suggestions were detected as duplicates, or `option` isn't `new`. Check the *Skipped* embed. |
| `/voicestatus` → status not updated | The voice channel is empty. It must have at least 1 member. |
| `SERVER_ID … not found in guild cache` | The bot hasn't been invited to that server, or the ID is wrong. Run `npm run guilds`. |
| Announcement → `❌ Access denied` | The user doesn't have role `1483208995031355543`. Check with `npm run rolecheck`. |
| Announcement → `❌ Bot lacks permission…` | Grant the bot `View Channel` + `Send Messages` + `Mention Everyone` in the target channel. |
| Announcement sent without a ping | The bot needs `Mention Everyone` **in that specific channel** (not just at the guild level). |

---

## 📦 Dependencies

```json
{
  "discord.js": "^14.16.3",
  "axios": "^1.7.7",
  "dotenv": "^16.4.5"
}
```

---

## 👨‍💻 Developer Info

<div align="center">

<table>
<tr>
<td align="center" width="200">

**Runtime**
<br>
Node.js 18+

</td>
<td align="center" width="200">

**Architecture**
<br>
Modular (commands / handlers / services / utils)

</td>
<td align="center" width="200">

**Testing**
<br>
143 total offline/mocked checks across 5 suites

</td>
</tr>
</table>

<br>

<sub>Built with discord.js v14 · axios · dotenv</sub>

</div>

---

<div align="center">
<sub>© Aegis AI Bot — Documentation generated for internal/project use.</sub>
</div>
