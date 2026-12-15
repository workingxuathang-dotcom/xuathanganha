# Vendored page libraries (tests only)

The browser tests serve these files in place of cdn.jsdelivr.net (CDP `Fetch` interception in `../cdp.mjs`),
so the suite needs no internet. The browser still checks each body against the `integrity` hash in `web/index.html`.

| File | URL | integrity (sha384) |
|---|---|---|
| `supabase.js` | https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js | `sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV` |
| `chart.umd.min.js` | https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js | `sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ` |

If `web/index.html` moves to a new version: download the new file with curl, check
`openssl dgst -sha384 -binary FILE | openssl base64 -A` equals the new hash, replace it here and update `VENDOR` in `../cdp.mjs`.
