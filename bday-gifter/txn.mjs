#!/usr/bin/env node
// Bday Gifter — transaction-journey state store (the SINGLE SOURCE OF TRUTH for gift handoffs).
//
// Any session (webchat, WhatsApp/Usurper, cron) reads/writes this so a "checkout <name>"
// reply landing in ANY session can deterministically pick up the right loaded basket —
// no guessing, no reconciling against prose logs.
//
// State file: bday-gifter/state/pending-gifts.json
//
// Usage:
//   node txn.mjs list                      # active (basket_loaded) transactions
//   node txn.mjs get <name|id>             # resolve one transaction (for checkout handoff)
//   node txn.mjs add '<json>'              # upsert a transaction (by id)
//   node txn.mjs set-status <id> <status>  # basket_loaded | needs_headed_load | checked_out | cleared | failed
//
// Statuses:
//   basket_loaded     = added to the basket in the signed-in Chrome; cart ready —
//                       checkout = re-open cartUrl in that browser for the owner to pay
//   needs_headed_load = product chosen but Chrome/tab was unavailable, so NOT yet in a basket —
//                       load = open productUrl and add to cart; then the owner pays
//   node txn.mjs all                       # dump full file

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const STATE_DIR = path.join(__dir, 'state');
const FILE = path.join(STATE_DIR, 'pending-gifts.json');

function load() {
  if (!fs.existsSync(FILE)) return { version: 1, updatedAt: null, pending: [] };
  return JSON.parse(fs.readFileSync(FILE, 'utf8'));
}
function save(db) {
  db.updatedAt = new Date().toISOString();
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 2) + '\n');
}
function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

const [cmd, ...rest] = process.argv.slice(2);
const db = load();

switch (cmd) {
  case 'add': {
    const entry = JSON.parse(rest.join(' '));
    if (!entry.id) entry.id = `${slug(entry.friend)}-${entry.partyDate || ''}`.replace(/-$/, '');
    entry.updatedAt = new Date().toISOString();
    const i = db.pending.findIndex(e => e.id === entry.id);
    if (i >= 0) { entry.createdAt = db.pending[i].createdAt || entry.createdAt; db.pending[i] = { ...db.pending[i], ...entry }; }
    else { entry.createdAt = entry.createdAt || entry.updatedAt; entry.status = entry.status || 'basket_loaded'; db.pending.push(entry); }
    save(db);
    console.log(JSON.stringify(db.pending.find(e => e.id === entry.id), null, 2));
    break;
  }
  case 'get': {
    const q = (rest.join(' ') || '').toLowerCase();
    // match by id, or by friend name; prefer status=basket_loaded, newest first
    const cands = db.pending
      .filter(e => e.id.toLowerCase() === q || (e.friend || '').toLowerCase() === q || e.id.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const active = cands.find(e => ['basket_loaded', 'needs_headed_load'].includes(e.status)) || cands[0];
    if (!active) { console.log(JSON.stringify({ error: 'no_match', query: q })); process.exit(2); }
    console.log(JSON.stringify(active, null, 2));
    break;
  }
  case 'set-status': {
    const [id, status] = rest;
    const e = db.pending.find(x => x.id === id);
    if (!e) { console.log(JSON.stringify({ error: 'not_found', id })); process.exit(2); }
    e.status = status; e.updatedAt = new Date().toISOString();
    save(db);
    console.log(JSON.stringify(e, null, 2));
    break;
  }
  case 'list': {
    const active = db.pending.filter(e => ['basket_loaded', 'needs_headed_load'].includes(e.status));
    console.log(JSON.stringify(active, null, 2));
    break;
  }
  case 'all':
  default:
    console.log(JSON.stringify(db, null, 2));
}
