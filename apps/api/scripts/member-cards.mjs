#!/usr/bin/env node
// Sets up membership cards in a database.
//
//   node scripts/member-cards.mjs plans --business <id> [--hide-others]   the four card plans and prices
//   node scripts/member-cards.mjs load <card-list.csv> --shop <id>        the printed cards
//
// Local by default; --staging or --production for the others. The card list holds the secret code
// of every card, so it stays outside this (public) repo: it's read, written to a private temp file
// for wrangler, and that file is deleted. Codes are never printed.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API_DIR, DB_FLAGS, DB_NAME } from './lib/target.mjs';
import { cardsSql, plansSql, readCardList } from './lib/member-cards.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

let sql;
let done;
if (args[0] === 'plans') {
  const business = value('--business') ?? stop('Say which business: --business <id>');
  sql = plansSql({ business, hideOthers: flag('--hide-others') });
  done = 'The four card plans are set up.';
} else if (args[0] === 'load') {
  const shop = value('--shop') ?? stop('Say which branch: --shop <id>');
  const cards = readCardList(readFileSync(args[1] ?? stop('Give the card list file.'), 'utf8'));
  sql = cardsSql(shop, cards);
  done = `${cards.length} cards loaded.`;
} else stop('Use "plans" or "load". See the top of this file.');

const dir = mkdtempSync(join(tmpdir(), 'mana-cards-'));
try {
  const file = join(dir, 'cards.sql');
  writeFileSync(file, sql, { mode: 0o600 });
  const [name, flags] = flag('--production') ? ['mana_db', ['--remote']] : [DB_NAME, DB_FLAGS];
  execFileSync('npx', ['wrangler', 'd1', 'execute', name, ...flags, '--yes', `--file=${file}`], { cwd: API_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(`${done} (${flag('--production') ? 'production' : flag('--staging') ? 'staging' : 'local'})`);
} catch (e) {
  // wrangler's own message can quote the SQL, so only its reason is shown.
  stop(`Not done: ${/(SQLITE_\w+|constraint failed[^\n]{0,60}|no such table[^\n]{0,40})/.exec(String(e.stderr))?.[0] ?? 'wrangler failed'}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
