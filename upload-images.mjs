import { createClient } from '@supabase/supabase-js'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const key = process.env.SUPABASE_SERVICE_KEY
console.log('Key found:', key ? `yes (starts with ${key.slice(0, 10)})` : 'NO - key is empty')

const sb = createClient('https://tqhgxxqmzkxeyvzjljep.supabase.co', key)

const { data: buckets, error: bErr } = await sb.storage.listBuckets()
console.log('Buckets:', bErr ? `ERROR: ${bErr.message}` : buckets.map(b => b.name))

const dir = 'assets/img/products'
const files = readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f))
console.log('Images found:', files.length)

let ok = 0
for (const f of files) {
  const { error } = await sb.storage.from('sarees').upload(
    f.toLowerCase(),
    readFileSync(path.join(dir, f)),
    { contentType: 'image/jpeg', upsert: true }
  )
  if (error) console.log(`FAILED ${f}: ${error.message}`)
  else ok++
}
console.log(`Done: ${ok} of ${files.length} uploaded`)