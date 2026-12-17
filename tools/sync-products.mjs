/**
 * Copy the saree catalogue from assets/js/data/products.js into the Supabase "catalog" table.
 *
 * Run from the project folder (PowerShell):
 *   $env:SUPABASE_SERVICE_KEY="your-secret-key"; node tools/sync-products.mjs
 *   node tools/sync-products.mjs --dry-run     show what would change, change nothing (no key needed)
 *   node tools/sync-products.mjs --with-no-photo   also send sarees that have no photo (default: only sarees with photos)
 *   node tools/sync-products.mjs --new-only    only ADD sarees that are not in the database yet;
 *                                              rows already there (and your dashboard edits) are left alone
 *
 * Default (no flag): every saree in products.js is added or updated, so the Excel sheet wins
 * (node upload-images.mjs -> py tools/build_catalog.py -> node tools/sync-products.mjs).
 * Sarees that came from the sheet earlier but are no longer in products.js (e.g. sold) are switched off (active = false).
 * Sarees you added yourself in the Supabase Table Editor are never touched.
 *
 * The key is the SECRET key (Project Settings > API Keys > Secret keys, or the legacy service_role key).
 * It can change anything in the database: keep it on your computer only, never in website files or git.
 */
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SUPABASE_URL = 'https://qrluyaittantksuostiz.supabase.co'
const PRODUCTS_JS = 'assets/js/data/products.js'
const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')
const NEW_ONLY = args.includes('--new-only')
const WITH_NO_PHOTO = args.includes('--with-no-photo')

const key = process.env.SUPABASE_SERVICE_KEY
if (!DRY && !key) {
  console.error('Set SUPABASE_SERVICE_KEY first (Supabase dashboard > Project Settings > API Keys > secret / service_role).')
  process.exit(1)
}

// products.js is a browser file (window.SAREES = [...]); run it in a sandbox to read the list.
const sandbox = { window: {} }
vm.runInNewContext(readFileSync(PRODUCTS_JS, 'utf8'), sandbox)
const sarees = (sandbox.window.SAREES || []).filter(s => s && s.id && !s.sample)
if (!sarees.length) { console.error(`No sarees found in ${PRODUCTS_JS}.`); process.exit(1) }

const arr = v => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined).map(String) : [])
const int = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)))
const toRow = (s, i) => ({
  id: s.id,
  sku: s.sku || s.id,
  name: s.name,
  subtitle: s.subtitle ?? null,
  description: s.description ?? null,
  weave: s.weave ?? null,
  fabric: s.fabric ?? null,
  fabric_master: s.fabricMaster ?? null,
  fabric_sub: s.fabricSub ?? null,
  colour: s.colour ?? null,
  colour_label: s.colourLabel ?? null,
  occasion: s.occasion ?? null,
  occasions: arr(s.occasions),
  wear: arr(s.wear),
  state: s.state ?? null,
  craft: s.craft ?? null,
  price: int(s.price) > 0 ? int(s.price) : null,
  discount: Math.min(90, Math.max(0, int(s.discount) || 0)),
  badge: s.badge ?? null,
  features: arr(s.features),
  image: s.image ?? null,
  images: arr(s.images),
  length: s.length ?? null,
  care: s.care ?? null,
  stock: int(s.stock),
  made_by: s.madeBy ?? null,
  contrast_border: typeof s.contrastBorder === 'boolean' ? s.contrastBorder : null,
  photo: !!s.photo,
  gallery: int(s.gallery) || 0,
  sold_out: !!s.soldOut,
  active: s.active !== false,
  sort_order: i,
  from_sheet: true,
})
// Only sarees with uploaded photos go to the database, so deleted photo-less sarees do not come back.
const rows = sarees.map(toRow).filter(r => WITH_NO_PHOTO || r.images.length > 0)

const sb = createClient(SUPABASE_URL, key || 'dry-run', { auth: { persistSession: false } })

let existing = []
if (!DRY) {
  const { data, error } = await sb.from('catalog').select('id, from_sheet, active')
  if (error) {
    console.error('Cannot read the catalog table:', error.message)
    console.error('Did you run supabase/migrations/003_products_catalog.sql in the SQL Editor?')
    process.exit(1)
  }
  existing = data
}
const have = new Map(existing.map(r => [r.id, r]))
const toWrite = NEW_ONLY ? rows.filter(r => !have.has(r.id)) : rows
const inSheet = new Set(rows.map(r => r.id))
const toHide = NEW_ONLY ? [] : existing.filter(r => r.from_sheet && r.active && !inSheet.has(r.id)).map(r => r.id)

const added = toWrite.filter(r => !have.has(r.id)).length
if (!WITH_NO_PHOTO) console.log(`${sarees.length - rows.length} sarees without photos skipped (use --with-no-photo to include them)`)
console.log(`${sarees.length} sarees in products.js · ${added} new · ${toWrite.length - added} updated · ${toHide.length} switched off (no longer in the sheet)`)
if (DRY) { console.log('DRY RUN - nothing was changed.'); process.exit(0) }

for (let i = 0; i < toWrite.length; i += 100) {
  const chunk = toWrite.slice(i, i + 100)
  const { error } = await sb.from('catalog').upsert(chunk, { onConflict: 'id' })
  if (error) { console.error(`Failed at rows ${i + 1}-${i + chunk.length}:`, error.message); process.exit(1) }
}
if (toHide.length) {
  const { error } = await sb.from('catalog').update({ active: false }).in('id', toHide)
  if (error) { console.error('Could not switch off removed sarees:', error.message); process.exit(1) }
}
console.log('Done. The website shows the new data within 5 minutes (sooner on a fresh visit).')
