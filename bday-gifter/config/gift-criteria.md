# Gift Criteria (always follow)

> Non-negotiable rules for every purchase. Budget is a hard cap.

## Budget
- **Hard cap: £20 per gift**, delivery included where possible. If delivery pushes the total over £20, flag it rather than silently exceed.

## Timing
- **Lead time: gift in hand at least 3 days before** the Saturday/Sunday party — buffer to recover if something goes wrong (out of stock, delivery slips, wrong item).
- Only propose items whose delivery ETA clears that 3-day buffer.

## Age targeting
- **Always buy for the age the child is TURNING INTO, and above.** A child turning 4 → choose toys rated **4+**, never 3-and-under.
- The turning age = the birthday age. If the calendar event states it (e.g. "Amir's 4th birthday"), use that. Otherwise assume the friend is the same school-cohort age as my kid and is turning (my kid's current age + 1).
- When in doubt between two age bands, round UP — a slightly-too-old gift beats a babyish one.

## Properties (what to buy)
- **Educational or creative.** Good examples:
  - Books
  - Small LEGO sets
  - 2D or 3D puzzles
  - Craft sets
  - Sticker books
  - Colouring books

## Deal breakers (never buy)
- Heavy plastic or synthetic material
- Sweets or food items (any)
- Electronics
- (Also honour any allergy/notes on the specific friend)

## Gift wrapping
- **No wrapping / no card from the retailer.** The kids wrap and make a card at home — that's the point.

## Retailer + checkout
- **Don't default to Amazon.** Pick the shop that best fits the specific gift and **prefer curated/department/specialist retailers**: John Lewis, Waterstones (books), Argos, Hobbycraft, Smyths / The Entertainer, Orchard Toys direct, indie toy shops.
- **Rotate** across gifts so it's not always the same shop — variety is part of the charm (the first run landed on John Lewis and it was glorious).
- Signed-in headed Chrome means **every retailer works** (John Lewis's bot-block is irrelevant on a real session).
- **Fall back to Amazon only when timing is tight** and it's the one shop that can deliver in time — and say so in the message.
- **Must support add-to-cart in the browser.**

### Process (one touchpoint, no window focus, laptop checkout)
The daily scan + cart-load drives Mounir's **real, signed-in Chrome** (the "Shopsta" browser) through the OpenClaw Chrome extension. It has a visible window (**not headless**), but only ever uses CDP-level actions (navigate / snapshot / evaluate / ref-click), so it **never steals window focus or switches macOS Spaces**. The basket persists in Mounir's signed-in retailer account. Any retailer is fine (not Amazon-only). When a gift is chosen:
1. Add it to the basket via the shared Chrome tab (cart persists in the signed-in account).
2. Send ONE combined message on BOTH channels — OpenClaw web (this session) AND WhatsApp — with the pick + "it's in your Shopsta Chrome basket, head over and check out."
3. When Mounir's ready, he goes to the Shopsta Chrome window (parked in Desktop 3), reviews, and pays. **I never click the final Buy/Pay and never enter payment info.**

One touchpoint per birthday: pick + cart done before pinging. Adding to cart spends no money and is reversible, so it's safe pre-approval.

### Transaction state (single source of truth)
When a basket is loaded, immediately record the transaction to `state/pending-gifts.json` via `node txn.mjs add '<json>'` (friend, friendOf, age, pronouns, partyDate, retailer, product, price_gbp, productUrl, **cartUrl**, browser profile, status=`basket_loaded`).

A "checkout <name>" / "load <name>" reply can land in ANY session (webchat or the WhatsApp "Usurper"). The handler MUST resolve it deterministically: `node txn.mjs get <name>` → read the `status` + `cartUrl`/`productUrl` + retailer. For `basket_loaded`, re-surface the cart by navigating the shared Chrome tab: `openclaw browser --browser-profile chrome navigate <cartUrl>`. For `needs_headed_load`, navigate `<productUrl>` then add to basket. **No `openclaw browser stop`/`start` — the signed-in Chrome is never stopped or launched by the agent.** Do NOT reconcile against the prose gifts-log. After purchase: `node txn.mjs set-status <id> checked_out`.

> The robust pointer is the **cartUrl** (basket lives in Mounir's signed-in account), not a browser tab handle (tabs are ephemeral).

### Browser: Mounir's signed-in "Shopsta" Chrome (extension profile `chrome`)
The flow drives Mounir's **real signed-in Chrome** via the OpenClaw extension profile `chrome`: `openclaw browser --browser-profile chrome <cmd>`. **No headless, no start/stop.** Use only CDP-level actions (navigate / snapshot / evaluate / ref-click) so it never steals focus or switches macOS Spaces — NEVER `click-coords` or `focus`.

Why this model: signed-in = **every retailer works** (John Lewis's headless block is irrelevant on a real headed session) and checkout is one click (already logged in). Mounir keeps the Shopsta Chrome open with a shared tab, parked in Desktop 3.

- **Load:** navigate the shared tab to the product, add to basket → `status=basket_loaded` + `cartUrl`. Basket persists in Mounir's account.
- **Self-bootstrap the tab first.** If `openclaw browser --browser-profile chrome tabs` shows none, open your own with `openclaw browser --browser-profile chrome open about:blank --label bday`. As long as the Shopsta Chrome is open with the OpenClaw extension, that tab auto-joins the OpenClaw tab group and is fully drivable — **no manual step from Mounir needed.**
- **Only if that `open` errors** (Chrome fully closed / extension gone) can you not load: `status=needs_headed_load` + `productUrl`, and give Mounir the exact share instruction: *"In your Shopsta Chrome, click the OpenClaw extension icon in the toolbar on any tab to share it (joins the OpenClaw tab group), then reply `load <name>`."*

**Default handoff message** (basket_loaded): the item is ALREADY in Mounir's signed-in Shopsta basket, so just tell him to *head to his Shopsta Chrome (Desktop 3) and check out* — don't imply I need to open a browser or add a card. The `checkout <name>` command is OPTIONAL, only for when the shared tab has navigated away and he wants me to re-surface the cart: `txn.mjs get <name>` → navigate the shared `chrome` tab to `cartUrl`. For `needs_headed_load`: navigate `productUrl` then add to basket. **HARD RULE: never click the final Buy/Pay** (his account may be 1-click). After purchase: `set-status <id> checked_out`.

> Note: the loaded basket lives in **Mounir's own signed-in Chrome** (the "Shopsta" browser), so checkout is one click — he's already logged into the retailer. The handoff is simply him switching to that already-open window (Desktop 3); the `checkout <name>` command is only needed if the shared tab has navigated away and he wants me to re-open the cart.
