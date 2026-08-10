# 🎁 Bday Gifter

Automates buying gifts for my kids' friends' birthday parties, end to end: it scans a
shared calendar, works out who the birthday is for and how old they're turning, picks a
suitable present, and **loads it into a basket in my own signed-in browser** — then pings
me to review and pay. It never spends money on its own.

Built on [OpenClaw](https://docs.openclaw.ai): a daily cron job wakes an agent that runs
the scan, drives a browser via the OpenClaw Chrome extension, records state, and messages
me on OpenClaw web + WhatsApp.

---

## The Flow

1. **Scan** — Daily cron scans the shared calendar for birthdays landing on a **Saturday or
   Sunday within the next 10 days** (`scan.mjs`).
2. **Deduce the kid** — For each birthday, work out *which of my children* they're friends
   with (from the invite text if present, else by matching the name against the per-kid
   friends lists in `config/`).
3. **Deduce age** — Back out the age the child is **turning into** from the friends-list
   entry or the invite (`giftForAge` = current age + 1, or an explicit "Nth birthday").
4. **Deduce pronouns** — Infer from name + any pronoun noted on the invite/list. **If in
   doubt, ask** — never guess on ambiguous names.
5. **Pick a gift** — Choose a present that fits `config/gift-criteria.md` (budget, age,
   educational/creative, retailer variety).
6. **Load the basket** — Add it to the basket in your signed-in Chrome (see
   [Browser model](#browser-model)). Record the transaction to the state store.
7. **Notify** — One combined message on **both** channels (OpenClaw web + WhatsApp) with the
   pick, price, delivery ETA, reason, and a checkout nudge.
8. **I check out** — I open the already-loaded basket and pay. **The agent never clicks the
   final Buy/Pay.**

---

## Browser model

The agent drives your **real, signed-in Chrome** (the OpenClaw browser) through the
[OpenClaw Chrome extension](https://docs.openclaw.ai/tools/chrome-extension), profile
`chrome`:

```
openclaw browser --browser-profile chrome <cmd>
```

- **Has a window, but never steals focus.** It only uses CDP-level actions (navigate /
  snapshot / evaluate / ref-click) — never `click-coords` or `focus` — so it won't grab the
  cursor or switch macOS Spaces while you're working. (It is **not** headless.)
- **Signed-in = every retailer works.** Because it's a real logged-in session, sites that
  block bots/headless (e.g. John Lewis) work fine, and checkout is one click.
- **The basket persists in your retailer account**, so the handoff is just switching to the
  OpenClaw Chrome window and paying.

### Sharing a tab (usually automatic)

The agent can only see/drive tabs inside the **OpenClaw tab group**. As long as the OpenClaw
Chrome is open with the extension installed, the agent **self-bootstraps a tab** — if none is
shared it runs `... open about:blank --label bday`, which auto-joins the group. **No manual
step needed** in normal use.

The only time the agent can't act is when Chrome is **fully closed**. Then it asks:

> *"In your OpenClaw Chrome, click the OpenClaw extension icon in the toolbar on any tab to
> share it (it joins the OpenClaw tab group), then reply `load <name>`."*

---

## State: single source of truth

All live transaction state lives in `state/pending-gifts.json`, read/written **only** via
`txn.mjs`. The prose `log/gifts-log.md` is a human-readable audit mirror — never the source
of truth.

```
node txn.mjs list                     # active (basket_loaded) transactions
node txn.mjs get <name|id>            # resolve one transaction (checkout handoff)
node txn.mjs add '<json>'            # upsert a transaction (keyed by id)
node txn.mjs set-status <id> <status> # basket_loaded | needs_headed_load | checked_out | cleared | failed
```

**Dedup / resume:** the state store is never cleared — it's the durable record of each gift's
journey. `scan.mjs` cross-references it and tags each match:

- `done` (checked_out) → skip, never re-buy
- `in_flight` (basket_loaded / needs_headed_load) → don't re-buy; only remind if the party is
  ≤3 days away and still unpaid
- `new` → proceed

This is how a birthday reappearing on consecutive daily scans is never bought twice, and an
incomplete journey gets picked up where it left off.

---

## Gift rules (summary)

Full rules in `config/gift-criteria.md`. Highlights:

- **£20 hard cap**, delivery included.
- **Age up:** buy for the age the child is *turning into* and above (turning 4 → 4+ toys).
- **Educational / creative:** books, small LEGO, puzzles, craft/sticker/colouring sets.
- **Never:** heavy plastic/synthetic, sweets/food, electronics.
- **≥3-day lead** before the party (flag if too tight).
- **Retailer variety:** don't default to Amazon — prefer curated/specialist shops (John
  Lewis, Waterstones, Argos, Hobbycraft, Smyths, Orchard Toys direct) and rotate. Amazon is a
  timing fallback only.
- **No gift wrap / no card** — the kids do that at home.

---

## Setup (self-serve)

Everything private lives in `.env` (gitignored) and the real `config/friends-*.md` /
`config/kids.md`. Templates are committable.

> 🤖 **Don't want to do this by hand? Just ask.** Every step tagged 🤖 below is something you
> can hand to your OpenClaw agent in plain English — no CLI, no config editing. Just say what
> you want and it'll wire it up (and ask you for the bits only you have, like your calendar
> URL). The manual instructions are here for when you'd rather do it yourself or check its work.

1. **Install & pair OpenClaw** with the Chrome extension, and create a browser profile named
   `chrome` bound to the browser you'll shop in. See
   [OpenClaw Chrome extension docs](https://docs.openclaw.ai/tools/chrome-extension).
   > 🤖 *e.g. “pair my Chrome extension and set up a browser profile called `chrome`” — I'll
   > walk you through the parts that need your click.*
2. `cp .env.example .env` and fill in your calendar's **Secret iCal URL**
   (Google Calendar → Settings and sharing → Integrate calendar → *Secret address in iCal
   format*). Set your notification target(s) — currently the WhatsApp number lives inline in
   the cron job's prompt (search for the `target=` value); swap it for yours.
   > 🤖 *e.g. “here's my secret iCal URL and my WhatsApp number — set them up” — I'll create
   > `.env` and drop the number into the cron for you.*
3. Fill in `config/kids.md` and one `config/friends-<kid>.md` per child (copy
   `config/friends-TEMPLATE.md`). Set your rules in `config/gift-criteria.md`.
   > 🤖 *e.g. “my kids are <Child A> (born 12 May 2020) and <Child B> (born 8 Sep 2022); here
   > are their friends…” — I'll fill the config files in the right format.*
4. Test the scan: `node scan.mjs --days 10 --json`.
   > 🤖 *e.g. “run the birthday scan and show me what's coming up”.*
5. Create the daily cron (08:00 local) that runs the scan + load + notify flow. Run it in an
   **isolated** session (`sessionTarget: isolated`) — **not** your main/dashboard session (see
   Scheduling notes for why). An isolated run has no chat to reply into, so it must deliver
   results explicitly: `sessions_send` to your dashboard session (web) + the `message` tool to
   WhatsApp.
   > 🤖 *e.g. “create the daily birthday cron at 8am, run it isolated, and ping my WhatsApp” —
   > I'll create the whole job (schedule, delivery, failure alert) for you. This is the easiest
   > one to just delegate.*

> **Privacy:** `config/friends-*.md` and `config/kids.md` contain children's names/DOBs.
> Decide before publishing whether to ship only templates and gitignore the real ones.

---

## Structure

```
bday-gifter/
├── .env                      # secrets (gitignored) — calendar URL, notify target
├── .env.example              # committable template
├── scan.mjs                  # calendar scan + friends match + journey tagging
├── txn.mjs                   # transaction state store CLI (single source of truth)
├── README.md                 # this file
├── config/
│   ├── kids.md               # my kids' names, nicknames, DOBs
│   ├── friends-<kid>.md      # one friends list per kid (+ friends-TEMPLATE.md)
│   ├── gift-criteria.md      # gifting rules + budget + browser/checkout model
│   └── calendar.md           # how to read the shared calendar
├── state/
│   └── pending-gifts.json    # AUTHORITATIVE live transaction state (via txn.mjs)
└── log/
    └── gifts-log.md          # human-readable audit mirror (not source of truth)
```

---

## Scheduling notes

- The cron runs **inside the OpenClaw Gateway**, which runs on the laptop. It's scheduled for
  **08:00** local.
- **Run it isolated, not session-bound.** Originally the job was bound to a persistent session
  (the dashboard). That turned out fragile: the scheduled agent-turn contended with that
  session and died mid-run with `AbortError: agent run aborted` — twice over one weekend —
  which left the job silently disabled and skipping days. Switching to `sessionTarget:
  isolated` (a fresh ephemeral session per run) removes the contention.
- **Isolated ⇒ deliver explicitly.** An isolated run has no chat to reply into, so the payload
  pushes its summary out itself: `sessions_send` → dashboard session (web) and the `message`
  tool → WhatsApp. (Never use `sessions_send` for WhatsApp.)
- **Fail loud.** A `failureAlert` (mode `announce`, WhatsApp target, `after: 1`) now fires on
  the first errored run — so a silent death can't swallow a day again.
- If the laptop is asleep/off at 08:00, the Gateway replays the missed cron when it next wakes,
  so opening the laptop later still triggers that day's scan. (Worth re-verifying under the
  isolated target; the only true dead zone is while the laptop is fully off.)
- The scan is **silent when there's nothing to report** (sends nothing on either channel), so
  an early slot is safe.

---

## Status

**Live and running.**
- Calendar feed connected; `scan.mjs` fetches, matches friends lists, and tags journey/age.
- Kids configured (two children, each with their own friends list).
- Gift criteria set; retailer-variety + self-bootstrap-tab behaviour baked into the daily cron.
- Full flow working: scan → gift pick → basket load in signed-in Chrome → state recorded →
  dual-channel notify → I check out. Agent never pays.

**Nice-to-haves:** longer scan window on quiet weeks; catch-up trigger for the (rare) fully-off
morning; boot-autostart for the Gateway.
