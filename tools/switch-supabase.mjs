/**
 * Point the whole website at a different Supabase project (e.g. a new one on your own account).
 *
 * Run from the project folder (PowerShell):
 *   node tools/switch-supabase.mjs https://YOURREF.supabase.co sb_publishable_xxxxxxxx
 *
 * The first value is the Project URL, the second the PUBLISHABLE key (Project Settings > API Keys).
 * Never pass the secret / service_role key here: these files are public website files.
 *
 * It replaces the old project address and key in every file that uses them, including the photo
 * links in products.js. Photo links keep the same path, so they work again once you re-run
 * node upload-images.mjs against the new project.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const [urlArg, key] = process.argv.slice(2)
const m = String(urlArg || '').trim().match(/^(?:https:\/\/)?([a-z0-9]{20})(?:\.supabase\.co)?\/?$/i)
if (!m || !key) {
  console.error('Usage: node tools/switch-supabase.mjs https://YOURREF.supabase.co sb_publishable_xxxxxxxx')
  process.exit(1)
}
if (/^sb_secret_/.test(key) || /service_role/.test(Buffer.from(key.split('.')[1] || '', 'base64').toString())) {
  console.error('That is a SECRET key. Use the publishable key here; the secret key must never go in website files.')
  process.exit(1)
}
const NEW_URL = `https://${m[1].toLowerCase()}.supabase.co`

const FILES = [
  'assets/js/data/catalog-db.js',
  'assets/js/config/supabase-client.js',
  'assets/js/config/razorpay.js',
  'upload-images.mjs',
  'tools/sync-products.mjs',
  'assets/js/data/products.js',
  'tools/source/saree-images.json',
]
const URL_RE = /https:\/\/[a-z0-9]{20}\.supabase\.co/g
const KEY_RE = /(key:\s*')[^']*(')/g   // the publishable key lines in catalog-db.js / supabase-client.js

let changed = 0
for (const f of FILES) {
  if (!existsSync(f)) { console.warn(`skip (not found): ${f}`); continue }
  const before = readFileSync(f, 'utf8')
  let after = before.replace(URL_RE, NEW_URL)
  if (/catalog-db\.js$|supabase-client\.js$/.test(f)) after = after.replace(KEY_RE, `$1${key}$2`)
  if (after !== before) { writeFileSync(f, after); changed++; console.log(`updated ${f}`) }
}
console.log(`\n${changed} files now use ${NEW_URL}.`)
console.log('Next: run 003 (and 001, 002) in the new SQL Editor, then upload-images.mjs and tools/sync-products.mjs with the NEW secret key.')
console.log('Then bump the cache tag so visitors get the new files:  py tools/site_tools.py version 9')
