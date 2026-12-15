# AI Group Chat — User Guide

**English** | [简体中文](USER_GUIDE.zh-CN.md)

Applies to v1.1.0 (2026-12-15). UI labels may change; trust the app's current wording.

---

## 0. Quick start

1. Install and launch **AI Group Chat** (Windows; unsigned installer).
2. Open **Settings → API & models** and configure a **DeepSeek API Key** (used by default chat and the default Butler model).
   - Defaults: **Butler = DeepSeek (`deepseek-v4-pro`)**; A01/A02/A03 also DeepSeek; **xAI is not required**.
   - The Butler model is your choice: Settings → API & models → **Butler model** (DeepSeek / Grok (xAI)); more providers / dedicated keys: Contacts → Butler → Edit profile.
   - You only need an xAI key if you switch the Butler or a member to **Grok (xAI)**.
3. Click **Save** at the bottom.
4. Use **＋** on the chat page to create a DM or group; contacts can also start chats.
5. In a **group chat**, state the goal; the Butler breaks it down and assigns members. **DMs** are one-to-one.

---

## 1. Install & run

- Download `AI-Group-Chat-Setup-1.1.0.exe` from GitHub Releases.
- The installer is **unsigned**. On SmartScreen, choose **More info → Run anyway**.
- No account is required. Chats, memory, profiles and library live locally in `userData`.
- Requirements: Windows 10/11 x64. macOS is configured but **not notarized or verified on real hardware**.
- Upgrade/reinstall usually keeps `userData`; export regularly from **Settings → Data & backup**.

> Do not edit keys in `userData/config.json` by hand; use the app. Never upload or share `userData`.

---

## 2. API keys (most important)

### 2.1 Which keys do I need?

| Key | Used for | Required? | Where |
|---|---|---|---|
| **DeepSeek API Key** | Default chat for members without their own key (A01/A02/A03, etc.) + **default Butler model** | **Yes, for basic chat and default group chat** | Settings → API & models → Default endpoint (DeepSeek) |
| **xAI API Key** (Grok) | Optional: only if you switch the **Butler** or a member to Grok | **Optional** (not needed by open-source defaults; useful for local Grok setups) | Settings → API & models → Grok (xAI) |
| **Doubao / Volcengine Ark API Key** | Image/video generation (e.g. the artist) | Optional | Settings → API & models → Global Doubao (Volcengine Ark) |
| Search API key | Tavily / Bocha and similar providers | Optional; keyless providers are default | Settings → Web & vision |
| Vision key | Image / video-frame understanding | Optional; without it: offline OCR / metadata only | Settings → Web & vision |
| Custom endpoint key | Per-member OpenAI-compatible endpoint | Optional | Member profile (Contacts → member → model/API) |

> Important: **group chats are hosted by the Butler; the Butler defaults to DeepSeek**. If the Butler model or its key is missing, sending a group message is blocked immediately with a clear prompt instead of failing silently. xAI is only needed if you switch the Butler to Grok. **You choose the model; the app never switches it behind your back.**

### 2.2 Enter keys in Settings

1. Bottom-left **Settings** → **API & models**.
2. In the matching card:
   - **Default endpoint (DeepSeek)**: click **Fill in / Change**, paste the key (`sk-…`).
   - **Butler model**: choose provider **DeepSeek** (default) or **Grok (xAI)**, then a model (`deepseek-v4-pro` / `deepseek-chat` / `deepseek-flash`; xAI: `grok-4.7` / `grok-4.7-latest`). Click **Test Butler model** to verify; a warning appears if the model/key is missing.
   - **Global Doubao (Volcengine Ark)**: optional, for image/video generation.
   - **Grok (xAI)**: only needed when you select Grok (`xai-…`).
3. Click **Save** at the bottom. After saving, only **Configured / Not configured** is shown; the key value is never displayed again.
4. Verify: open a member's profile and click **Test connection**; or send “hello” in a DM.

### 2.3 Per-member key / model override

- **Contacts** → member → **Edit profile / profile home** → model settings:
  - choose provider (DeepSeek / Doubao / OpenAI / Grok / Custom);
  - set model, Base URL (custom only) and key;
  - **Test connection** → **Save profile**.
- Use when a member needs a different model, quota or billing account.

### 2.4 Key safety

- Keys are encrypted locally with Electron `safeStorage`; they are never included in chats, memory or exports.
- The UI never echoes a saved key; if lost, enter it again.
- Never put keys in chats, screenshots, README files or Git; revoke temporary tokens immediately.
- Search queries, images and video frames are sent to the relevant providers when those features are used; see [PRIVACY.md](../PRIVACY.md).

### 2.5 Common errors

| Symptom | Likely cause | Fix |
|---|---|---|
| `401` / Unauthorized / Invalid key | Wrong/expired key, accidental spaces | Re-paste key → Save |
| `402` / insufficient balance / spending limit | Provider account out of credit/quota | Top up or switch key/model |
| Group send blocked, prompts for Butler model/key | Butler model unselected or its key missing/unsaved | Settings → API & models → Butler model: pick provider + model, enter the key, Save, click **Test Butler model** |
| Group says “Butler is directing…” then fails | Wrong model name/key, quota, or network timeout | Read the error; test the Butler model; check xAI/DeepSeek key and quota; stop |
| Regular member does not reply | Missing DeepSeek or broken per-member key; network/quota | Read error bubble; check Settings/profile |
| `UND_ERR_CONNECT_TIMEOUT` | Network/proxy/base URL unreachable | Check network, Base URL; retry |

---

## 3. Basic chat

- **DM**: one-to-one with a single AI; pick it in the sidebar or Contacts.
- **Group**: several AI members + you; the **Butler** hosts and delegates by default.
- **Mention**: type `@` to pick a member, or write the member's name; mentioned members take priority.
- **Who speaks this turn** (above the composer):
  - Send normally: all members may respond as needed (unmentioned members may skip);
  - Click an avatar: **only** that member is called this turn (label becomes “Only”);
  - Click **All**: clear the pick, back to all-members-as-needed;
  - Hidden in DMs.
- **Copy**: each message has a **Copy** button; right-click offers Copy / Paste / Select all; `Ctrl+C` / `Ctrl+V` work.
- **Stop**: use the stop button while sending; on a Butler pause card choose **Continue (10 more rounds)** or **Summarize now**.
- **Language**: Settings → Language: English / 简体中文 (reloads the UI).
- **What gets translated in English mode:** UI labels, built-in sample chats, system notices, preset member descriptions, and the default human label. **Your own messages, custom chat names, member names, notes and custom self-introductions are not auto-translated** — they stay as you wrote them. That is intentional: silently rewriting user data would be worse than showing it.
- **Recent chats card**: close it with ×; dismissal is remembered. Clear `localStorage['aigc.hero.dismissed']` to bring it back.

---

## 4. Group chat: let the Butler direct and divide work

### 4.1 How it works

- Every group (non-DM) is hosted by the **Butler** (DeepSeek by default; switch to Grok or another model in Settings → Butler model). The Butler breaks down the goal, names members, assigns tasks, collects replies, summarizes, and asks you to decide.
- Members do not simply talk over each other: the Butler calls specific members through tools; their replies are posted to the group; the Butler decides the next step (continue, pause, summarize, ask you).
- The Butler is **not a 24/7 background daemon**: each round is triggered by one of your messages and ends when done. Hard limits: about 80 steps per round, about 120 seconds per model call; there is a stop button.
- It does not control your screen, keyboard, mouse or system shell, and does not order/publish/change prices in other apps. It works inside this app: chatting, reading/writing local material, calling members, running reviews. External actions (publishing, payment, price changes) need your explicit approval.
- **Missing or wrong configuration is surfaced:** if the Butler model is unselected or its key is missing, sending a group message is blocked with a prompt to open Settings → API & models → Butler model. Wrong model names, bad keys and quota errors are reported by the test button and in the group error bubble.

### 4.2 Create a group

1. Click **＋** next to “AI Group Chat” → **New group** (or Contacts → New group).
2. Name it and pick **2–3 members** (e.g. 顾衡 = architecture, 审慎之 = acceptance, 知衡 = business, 美工 = image/video).
3. Click **…** at the top-right of the chat to open **Group info**: rename, add/remove members (does not delete contacts/DMs), open profiles.
4. You do not need to add the Butler manually: it hosts the group regardless; whether “Butler” appears in the member list does not affect hosting.

### 4.3 State the task clearly

A good task = **goal + scope + constraints + deliverable + acceptance + division**.

**Template:**

> Butler, goal: create a December Douyin group-buy optimization plan for Wuyue store.
> Scope: only the 3 existing group-buys; do not change prices; do not touch Meituan.
> Division: 顾衡 reviews architecture/flow, 审慎之 red-teams, 知衡 reviews user value; the artist stays out.
> Deliverable per member: conclusion + evidence + must-fix + suggestions + how to verify.
> Requirement: you break it down and assign first; no open-ended everyone-talk; you summarize and bring it to me for a decision.

**What you will see:**

1. The Butler posts a “Directing…” card and calls members (individually or in parallel);
2. Member replies appear in the group;
3. The Butler may pause: choose **Continue (10 more rounds)** or **Summarize now**;
4. When it needs your decision, it asks you; reply directly;
5. At the end: summary/next steps; if unsatisfied, send another message to revise.

### 4.4 Control who participates

- **Who speaks / Only**: click avatars to call only those members; click **All** to clear.
- **Mention**: `@顾衡`, `@审慎之`, or “顾衡 and 审慎之, review this”.
- **Restrict scope**: say “only 顾衡 and 审慎之 speak; others stay out”; the Butler follows the roster.
- **Butler asks permission**: if it asks “may I skip the rest this time?”, answer allow / do not allow / keep the roster.
- **Stop**: use the stop button, or send “stop / pause here” (recognition depends on the current version).

### 4.5 Review panel (before plan/code changes)

- Use for plans, code, copy, pricing/activity rules: 2–3 members review independently.
- **Start it in a DM with the Butler** to avoid spamming the group; bring conclusions back if needed.
- Example:

> Butler, run the “Review panel” guide on this plan: <plan text / file path>.
> Reviewers: 顾衡 (architecture) and 审慎之 (red team). Each must output: pass / pass with conditions / fail, must-fix (with location), suggestions, verification method. Max 3 rounds; you summarize and bring it to me for the final call.

- The Butler loads its built-in **Review panel** guide; members reply in the required format; fail / pass-with-conditions requires revision and re-review; the same submission is capped at 5 rounds.
- The final decision is yours; the Butler organizes and summarizes. A missing or malformed reply is **not** a pass.

### 4.6 Butler DM vs group

| Use case | Where |
|---|---|
| Direction, advice, organizing a review, single questions | **Butler DM** (answers directly; does not auto-start multi-round discussion) |
| Multiple members actually working, delegation, mutual review, summaries | **Group** (Butler hosts; member replies go to the group) |
| Only one member should work | That member's DM, or **Only** in the group |

> In a DM, the Butler calling members uses isolated temporary sessions: replies go only to the Butler, not the group. For shared work and a visible record, use the group.

### 4.7 Task cards / continue / summarize

- On a Butler pause card:
  - **Continue (10 more rounds)**: keep going;
  - **Summarize now**: wrap up now.
- Complex tasks produce a process record; failures/timeouts are shown honestly and never counted as a pass.
- To change direction: send “stop, change to …, only … does it”; do not let the Butler continue in the wrong direction.

---

## 5. Members & models

- Preset members (names, avatars, duties and models can be edited in Contacts/profile):
  - **Butler (管家)**: DeepSeek (`deepseek-v4-pro`) by default; hosts group chats, delegates, organizes reviews; switchable in Settings/profile;
  - **A01 顾衡**: DeepSeek (`deepseek-v4-pro`) by default; architecture & plan review; Grok (xAI) optional;
  - **A02 周子涵**: DeepSeek Flash; adversarial / red team;
  - **A03 审慎之**: DeepSeek Pro; acceptance.
- New members: Contacts → **New contact**; set duty, model and optional dedicated key.
- Each member has a profile, memory book and notes; replies follow its duty/memory.
- In English mode, preset descriptions are translated; user-entered names, notes and custom text stay in the language they were written in.

---

## 6. Data, backup & privacy

- Data lives in local app `userData` (chats, config, members, library, backups).
- **Settings → Data & backup**: export/import, backups; exports **do not include keys**.
- Local-first, no vendor backend, no telemetry; content is sent to providers when you use models/search/vision.
- See [PRIVACY.md](../PRIVACY.md).
- Never share `userData`, `config.json` or `chats.json`; never commit them to Git.

---

## 7. FAQ

**Group shows nothing but “Butler is directing…”**  
First check the prompt: most often the Butler model is unselected or its key is missing — set it in Settings → API & models → Butler model and test. If configured, check key quota/model name/network; stop and retry; read the error bubble.

**Why is there no “Who speaks” bar in a DM?**  
A DM has only one AI; the bar appears only in groups.

**Why does a group list “平” while a DM does not?**  
Group member lists show 平 (chairman) + AIs; DMs show only the AI counterpart (fixed 2026-12-15).

**I changed a setting but nothing happened**  
Items marked Save need the bottom Save button; switches (AI permissions/rules) apply immediately. Test the key after saving.

**Will my key appear in chats/exports/logs?**  
No. Keys are encrypted locally and excluded from chats/memory/exports; they are sent only to the provider when that model is called.

**Can I open the same session in multiple windows?**  
No — multi-window/read-only mirror windows were removed. Use a single window plus copy/export.

**Does macOS work?**  
A build is configured but not notarized or verified on real hardware; Windows comes first.

**Why does the installer trigger SmartScreen?**  
It is unsigned. Choose More info → Run anyway, and only download from this project's Releases.

---

## 8. Developers: run from source

```bash
git clone <repo>
cd ai-group-chat
npm ci
npm run dev
```

- Config example: `config.example.json` (`apiKey` empty); `DEEPSEEK_API_KEY` env var is also supported.
- Verify: `npm run verify`; package: `npm run package:win`.
- Custom endpoints/models: Settings → API & models; or a member's profile.
- Never commit keys, `userData/`, `chats.json`; FFmpeg is documented in `scripts/fetch-ffmpeg.md`.

---

## 9. Known limits (honest version)

- Windows first; unsigned installer; macOS not notarized/verified.
- Group chat is hosted by the Butler, which defaults to DeepSeek; you can switch it to Grok (xAI) or another model in Settings → Butler model. If the model is unselected or misconfigured, the app blocks group chat with a clear prompt (member DMs still work with DeepSeek).
- The Butler is message-triggered, not a 24/7 autonomous monitor; no screen/keyboard/system-shell control; no cross-app ordering/publishing.
- AI makes mistakes: amounts, prices, stock and external publishing must be human-verified. Do not let AI make the final call on those.
- No commercial SLA; third-party model/search/media availability and billing follow their own terms.
