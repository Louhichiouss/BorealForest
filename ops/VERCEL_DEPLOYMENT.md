# BorealForest Vercel release

`vercel.json` builds the Angular production bundle into
`dist/BorealForest/browser`, proxies `/borealforest-api/*` to
`https://server.oxyboreal.com/borealforest-api/*`, and sends all other paths
to Angular's `index.html`. API responses are explicitly marked private and
non-cacheable. The Angular production API base remains the relative
`/borealforest-api/`.

For local sandbox CRUD, `npm run start:sandbox` proxies that same API prefix to
the local guarded PHP router; see the PHP repo's `deploy/SANDBOX_CRUD.md` for
the separate pinned database mode and synthetic-write gates.

## Vercel project settings

- Root directory: repository root.
- Install: `npm ci`.
- Build: `npm run build -- --configuration production`.
- Output: `dist/BorealForest/browser`.
- Attach the approved production frontend domain before configuring the PHP
  allowed-origin list. Do not enable preview access to real patient data.

## Preview-to-production sequence

1. Import the Angular repository into Vercel without changing the production
   alias; deploy a preview only after the PHP staging vhost is ready.
2. On that preview, verify `/admin` and other direct Angular routes return the
   SPA, and verify an unauthenticated API request returns JSON 401 rather than
   an HTML fallback.
3. Through the preview only, test login, cookie persistence across requests,
   CSRF rejection/acceptance, and a synthetic sandbox CRUD write/read/update/
   archive cycle. Confirm the browser stores a Secure, HttpOnly,
   SameSite=Lax cookie with Path `/borealforest-api/` and no Domain attribute.
4. Confirm the Vercel external rewrite forwards POST body, `Cookie`, `Origin`,
   `X-CSRF-Token`, and upstream `Set-Cookie`. Confirm sensitive API GET
   responses have `Cache-Control: private, no-store` and are not cached.
5. Only after separate approval, promote the reviewed Vercel production build
   and switch the production PHP/API traffic. Keep patient and financial write
   flags unset until production schema/grants and write activation are separately
   approved.

Vercel documents external rewrites as reverse proxy forwarding to external
origins. The deployed preview remains the acceptance test for the exact cookie
and header behavior needed by PHP sessions.
