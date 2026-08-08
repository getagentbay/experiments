#!/usr/bin/env node
// Bday Gifter — scan shared Google Calendar for birthday parties on Sat/Sun in the next N days,
// then match each against the kids' friends lists to deduce which child / age / pronouns.
//
// Usage: node scan.mjs [--days 10] [--file cal.ics] [--all] [--json]
//   --days N   window size (default 10)
//   --file F   parse a local .ics instead of fetching (debug)
//   --all      include weekend events that don't look like birthdays
//   --json     print ONLY the JSON result (for cron/automation)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = path.join(__dir, 'config');

function getEnv(key) {
  const envPath = path.join(__dir, '.env');
  if (!fs.existsSync(envPath)) return null;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && m[1] === key) return m[2];
  }
  return null;
}

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def;
};
const DAYS = parseInt(opt('days', '10'), 10);
const FILE = opt('file', null);
const SHOW_ALL = !!opt('all', false);
const JSON_ONLY = !!opt('json', false);

// ---------- ICS ----------
async function getIcs() {
  if (FILE) return fs.readFileSync(path.join(__dir, FILE), 'utf8');
  const url = getEnv('CALENDAR_ICS_URL');
  if (!url) throw new Error('CALENDAR_ICS_URL not set in .env');
  const res = await fetch(url);
  if (!res.ok) throw new Error('Fetch failed: HTTP ' + res.status);
  return await res.text();
}
const unfold = (t) => t.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');

function parseEvents(text) {
  const events = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const key = line.slice(0, idx).split(';')[0];
      const val = line.slice(idx + 1);
      if (key === 'DTSTART') cur.dtstart = val;
      else if (key === 'SUMMARY') cur.summary = val;
      else if (key === 'DESCRIPTION') cur.description = val;
      else if (key === 'LOCATION') cur.location = val;
      else if (key === 'RRULE') cur.rrule = val;
    }
  }
  return events;
}
function parseDate(val) {
  const m = val.match(/(\d{4})(\d{2})(\d{2})/);
  return m ? { y: +m[1], mo: +m[2], d: +m[3] } : null;
}
const toUTC = ({ y, mo, d }) => new Date(Date.UTC(y, mo - 1, d));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const BDAY_RE = /(birthday|b-?day|🎂|🎈|🥳|🎉)/i;

// ---------- friends lists ----------
function ageFromDob(dob) {
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  const md = (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  if (md < m * 100 + d) age--;
  return age;
}
function loadKids() {
  const text = fs.readFileSync(path.join(CONFIG, 'kids.md'), 'utf8');
  const kids = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) { cur = { name: h[1], dob: null, listFile: null }; if (!/^</.test(cur.name)) kids.push(cur); continue; }
    if (!cur) continue;
    const dob = line.match(/DOB:\s*(\d{4}-\d{2}-\d{2})/);
    if (dob) cur.dob = dob[1];
    const lf = line.match(/friends-([a-z0-9]+)\.md/i);
    if (lf) cur.listFile = `friends-${lf[1]}.md`;
  }
  return kids.filter(k => k.dob && k.listFile);
}
function normalizeName(n) {
  return n.replace(/\(.*?\)/g, '').replace(/\?/g, '').replace(/\bN\b\s*$/, '').trim();
}
function matchTokens(name) {
  const clean = normalizeName(name);
  const toks = new Set([clean]);
  const first = clean.split(/[\s-]/)[0];
  if (first && first.length >= 3) toks.add(first);
  return [...toks];
}
function loadFriends(kids) {
  const friends = [];
  for (const kid of kids) {
    const p = path.join(CONFIG, kid.listFile);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split('\n');
    let cols = null;
    for (const line of lines) {
      if (!line.trim().startsWith('|')) continue;
      const cells = line.split('|').slice(1, -1).map(c => c.trim());
      if (/^-+$/.test(cells[0]?.replace(/[-: ]/g, '-'))) continue; // separator
      if (!cols) { // header row
        cols = cells.map(c => c.toLowerCase());
        continue;
      }
      const get = (h) => { const i = cols.indexOf(h); return i >= 0 ? cells[i] : ''; };
      const child = get('child');
      if (!child) continue;
      const notes = get('notes') || '';
      if (/active:\s*no/i.test(notes)) continue; // left school
      friends.push({
        display: child,
        kidOwner: kid.name,
        pronouns: get('pronouns') || '?',
        assumedAge: ageFromDob(kid.dob),
        tokens: matchTokens(child),
        notes,
      });
    }
  }
  return friends;
}

function matchFriends(summary, friends) {
  const hay = summary || '';
  const seen = new Set();
  const out = [];
  for (const f of friends) {
    for (const tok of f.tokens) {
      const re = new RegExp(`(^|[^\\p{L}])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu');
      if (re.test(hay)) {
        const k = f.display + '|' + f.kidOwner;
        if (!seen.has(k)) { seen.add(k); out.push(f); }
        break;
      }
    }
  }
  return out;
}

// ---------- run ----------
const now = new Date();
const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const endUTC = new Date(todayUTC.getTime() + DAYS * 86400000);

// ---------- transaction state (dedup / resume across daily scans) ----------
function slugName(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function loadState() {
  const p = path.join(__dir, 'state', 'pending-gifts.json');
  if (!fs.existsSync(p)) return { pending: [] };
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { pending: [] }; }
}
const state = loadState();
function txnFor(friend, date) {
  const id = `${slugName(friend)}-${date}`;
  const e = (state.pending || []).find(x => x.id === id);
  return { id, status: e ? e.status : 'none' };
}
const DONE = new Set(['checked_out']);
const INFLIGHT = new Set(['basket_loaded', 'needs_headed_load']);

const kids = loadKids();
const friends = loadFriends(kids);
const events = parseEvents(await getIcs());

const hits = [];
for (const ev of events) {
  if (!ev.dtstart) continue;
  const base = parseDate(ev.dtstart);
  if (!base) continue;
  const candidates = [];
  const bd = toUTC(base);
  if (bd >= todayUTC && bd < endUTC) candidates.push(bd);
  if (ev.rrule && /FREQ=YEARLY/i.test(ev.rrule)) {
    for (const yr of [todayUTC.getUTCFullYear(), todayUTC.getUTCFullYear() + 1]) {
      const proj = new Date(Date.UTC(yr, base.mo - 1, base.d));
      if (proj >= todayUTC && proj < endUTC) candidates.push(proj);
    }
  }
  for (const date of candidates) {
    const dow = date.getUTCDay();
    if (dow !== 0 && dow !== 6) continue;
    const isBday = BDAY_RE.test(ev.summary || '');
    if (!SHOW_ALL && !isBday) continue;
    const matches = matchFriends(ev.summary, friends);
    const explicitAge = (ev.summary.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/) || [])[1];
    hits.push({
      date: date.toISOString().slice(0, 10),
      dow: DOW[dow],
      summary: (ev.summary || '').trim(),
      location: (ev.location || '').trim(),
      explicitAge: explicitAge ? +explicitAge : null,
      matches: matches.map(m => {
        const t = txnFor(m.display, date.toISOString().slice(0, 10));
        const currentAge = m.assumedAge;
        // "turning" age = the birthday age. Explicit "Nth birthday" wins; else current + 1.
        const turningAge = explicitAge ? +explicitAge : currentAge + 1;
        return {
          friend: m.display, friendOf: m.kidOwner, pronouns: m.pronouns,
          currentAge,
          turningAge,
          giftForAge: turningAge, // buy for this age and ABOVE
          txnId: t.id, txnStatus: t.status,
        };
      }),
      status: matches.length === 0 ? 'UNMATCHED' : matches.length === 1 ? 'MATCH' : 'AMBIGUOUS',
      // journey rollup: has this birthday already been handled / is it in-flight?
      journey: (() => {
        const sts = matches.map(m => txnFor(m.display, date.toISOString().slice(0, 10)).status);
        if (sts.some(s => DONE.has(s))) return 'done';
        if (sts.some(s => INFLIGHT.has(s))) return 'in_flight';
        return 'new';
      })(),
    });
  }
}
hits.sort((a, b) => a.date.localeCompare(b.date));

const result = { scannedAt: now.toISOString(), windowDays: DAYS, from: todayUTC.toISOString().slice(0,10), to: endUTC.toISOString().slice(0,10), hits };

if (JSON_ONLY) { console.log(JSON.stringify(result)); process.exit(0); }

console.log(`\n🎂 Window ${result.from} → ${result.to} (${DAYS}d). Kids: ${kids.map(k=>`${k.name}(${ageFromDob(k.dob)})`).join(', ')}. Friends indexed: ${friends.length}\n`);
if (!hits.length) { console.log('  (no weekend birthdays in window)\n'); }
for (const h of hits) {
  const tag = h.status === 'MATCH' ? '✅' : h.status === 'AMBIGUOUS' ? '❓' : '⚠️';
  const jtag = h.journey === 'done' ? '  [✔ already sorted]' : h.journey === 'in_flight' ? '  [… in progress]' : '';
  console.log(`  ${tag} ${h.dow} ${h.date}  "${h.summary}"${jtag}`);
  if (h.location) console.log(`       📍 ${h.location}`);
  if (h.status === 'UNMATCHED') console.log(`       no friend match — likely not a kid party (or unlisted). review.`);
  for (const m of h.matches) console.log(`       → ${m.friend} (friend of ${m.friendOf}), turning ~${m.turningAge} → gift ${m.giftForAge}+, ${m.pronouns}${m.txnStatus !== 'none' ? '  ['+m.txnStatus+']' : ''}`);
  if (h.status === 'AMBIGUOUS') console.log(`       ⚠️ multiple matches — disambiguate (surname/class/invite).`);
}
console.log('');
console.log(JSON.stringify(result));
