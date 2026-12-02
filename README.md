# RAZ Pharmacy Management — web version

Static web app (served by GitHub Pages) with data, logins and all stock/money rules on Supabase.

- `index.html`, `js/` — the app (Arabic, RTL). `config.js` holds the Supabase URL and the publishable key (public by design; data is protected by row-level security).
- `data/guide.json` — the Iraqi drug guide (3,009 items), imported once by the owner from the Drug guide page.
- `supabase/migrations` — database schema, business rules (SECURITY DEFINER functions) and security policies.
- `supabase/functions/admin-users` — edge function that creates staff accounts.
