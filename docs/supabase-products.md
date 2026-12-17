# Sarees in Supabase: setup and day-to-day use

The website now reads every saree from the Supabase table **`catalog`** (project `tqhgxxqmzkxeyvzjljep`).
Photos live in the Storage bucket **`sarees`**. If Supabase cannot be reached, the site falls back to
the built-in list in `assets/js/data/products.js`, so it never goes blank.

## Moving to a new Supabase project (your own account)

Nothing needs copying from the old project: the tables come from the SQL files, the sarees from `products.js`,
and the photos from your `saree-images` folder.

1. Go to https://supabase.com/dashboard and sign in **with your own account** (log out of your friend's first).
2. Click **New project**. Pick your organisation, name it `vastrika-weaves`, set a database password
   (save it somewhere safe), choose Region **South Asia (Mumbai)**, then click **Create new project**. Wait 1 to 2 minutes.
3. **Project Settings** → **API Keys**. Copy the **Publishable key** (starts with `sb_publishable_`).
   Your Project URL is `https://<project-id>.supabase.co`; the project id is in your browser's address bar (`/project/<project-id>`) and under **Project Settings** → **General**.
4. Point the website at it (PowerShell, in the project folder):
   ```powershell
   node tools/switch-supabase.mjs https://YOURID.supabase.co sb_publishable_xxxxxxxx
   py tools/site_tools.py version 9
   ```
5. **SQL Editor** → **New query**: paste and **Run** each file in turn:
   `supabase/migrations/001_razorpay_orders.sql`, then `002_payment_safety.sql`, then `003_products_catalog.sql`.
   (003 also creates the public `sarees` photo bucket.)
6. Copy the new **Secret key** (Project Settings → API Keys → Secret keys → Reveal), then:
   ```powershell
   $env:SUPABASE_SERVICE_KEY="paste-NEW-secret-key"
   node upload-images.mjs          # re-uploads every photo from saree-images\ to the new bucket
   py tools/build_catalog.py       # shows every saree that now has a photo
   node tools/sync-products.mjs    # loads the sarees into the database
   ```
7. Check: Table Editor → `catalog` has 306 rows, Storage → `sarees` has the photo folders, and the shop shows the sarees.
8. Payments are not live yet (Razorpay key is still a placeholder). When you set them up, deploy the
   functions to the new project: `supabase login`, `supabase link --project-ref YOURID`,
   `supabase secrets set --env-file supabase/.env`, `supabase functions deploy`.

After everything works you can delete the old project on your friend's account (Project Settings → General → Delete project).

## One-time setup (about 10 minutes)

1. **Create the table.** Supabase dashboard → your project → **SQL Editor** → **New query** →
   paste the whole of `supabase/migrations/003_products_catalog.sql` → **Run**. It should say "Success. No rows returned".
   (Safe to run again. If you never ran `001` and `002`, run them first only when you set up Razorpay payments; the catalogue does not need them.)
2. **Copy your secret key.** **Project Settings** → **API Keys** → under *Secret keys* click **Reveal** and copy it
   (older projects: the `service_role` key). This key can change everything: keep it on your computer only,
   never paste it into a website file, chat or git.
3. **Load the 306 sarees.** Open PowerShell in `D:\VastrikaWeaves-main\VastrikaWeaves-main` and run:
   ```powershell
   npm install                                   # only the first time
   node tools/sync-products.mjs --dry-run        # preview, changes nothing
   $env:SUPABASE_SERVICE_KEY="paste-secret-key-here"
   node tools/sync-products.mjs
   ```
4. **Check it.** Dashboard → **Table Editor** → `catalog`: you should see 306 rows (238 with `active` ticked; sold ones are off).
5. **See it on the site.** `py -m http.server 8000`, open http://localhost:8000/pages/shop.html. In the browser console,
   `VW_CATALOG_SOURCE` says `supabase` (or `cache`) when the data came from the database.
6. **If Razorpay payments are already deployed**, redeploy the order function once (it now refuses "price on request" sarees):
   `supabase functions deploy create-razorpay-order`

## Everyday tasks

| I want to… | Do this |
|---|---|
| Change a price, discount or stock | Table Editor → `catalog` → click the cell → edit → Save. Live within 5 minutes. |
| Hide a saree (sold / not ready) | Untick `active`. |
| Add a new saree by hand | Table Editor → `catalog` → **Insert row**. Fill at least `id` (e.g. the SKU), `sku`, `name`, `price` (empty = "Price on request"), `fabric_master` + `fabric_sub` (e.g. Silk / Soft Silk), `colour`, `occasion`, `occasions` (e.g. `{Festive,Wedding}`), `stock`, and photos (below). Use the same spellings as the shop filters. |
| Add photos | Storage → `sarees` → create a folder named after the SKU → upload. Click a photo → **Get URL**, and put the URLs in `images` as `{url1,url2}` (first = main photo) and the first one in `image`. Or put the photos in `saree-images/<number>/` and run `node upload-images.mjs` (it now updates the database too). |
| Reload everything from the client's Excel | `node upload-images.mjs` → `py tools/build_catalog.py` → `node tools/sync-products.mjs`. Only sarees with a photo are shown (add `--show-without-photos` to the build step to show all). The sheet wins: prices and details you edited in the dashboard for those sarees are overwritten. Use `--new-only` to only add new sarees and keep your dashboard edits. |

Sarees you add by hand in the dashboard are never changed or hidden by the sync script.

The sync script only sends sarees that have photos (add `--with-no-photo` to send all). To permanently remove every saree without photos from the database, run in the SQL Editor:

```sql
delete from public.catalog where coalesce(cardinality(images), 0) = 0;
```

Deleted sarees can only come back from the Excel sheet (once they have photos, or with `--with-no-photo`).

## How it is secured

- Row-level security is on. The website uses only the **publishable** key, which can **read** sarees that are `active`, and nothing else.
- Writing (adding, editing, deleting) works only in the dashboard or with the secret key in your own PowerShell.
- The Razorpay function still takes prices and stock from this same table, so a shopper can never change what they pay.

## Not yet connected

The admin panel's **Products** tab (`pages/admin.html`) still saves to the browser only, so edit sarees in the Supabase
dashboard for now. Moving that tab onto Supabase needs an admin login (Supabase Auth) so only you can write.
