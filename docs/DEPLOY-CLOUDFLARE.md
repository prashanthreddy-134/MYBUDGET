# MYBUDGET Cloudflare API deployment

## Architecture

- Express 5 API is hosted by Cloudflare Workers through `cloudflare:node`'s `httpServerHandler`.
- PostgreSQL remains on Supabase.
- The Worker connects through the existing Cloudflare Hyperdrive binding `HYPERDRIVE`.
- Each Worker invocation creates a request-scoped Prisma 6 client using `PrismaPg`; the client is disconnected after the HTTP request completes.
- Existing Node.js development uses the same routes and a lazily-created local Prisma client.

## Required Worker configuration

`apps/api/wrangler.jsonc` contains the Worker name, entry point, compatibility settings and Hyperdrive ID.

Set these values in the Cloudflare Worker settings:

- Secret `OWNER_SETUP_SECRET`: a unique random secret of at least 32 characters.
- Variable `CORS_ORIGIN`: the exact deployed frontend origin, e.g. `https://your-frontend-domain.example`. Do not use `*` with credentialed cookies.

The Worker config already supplies `NODE_ENV=production`.

## Before first deployment

1. Ensure the Supabase schema has been reviewed and the migration is safe.
2. Apply the migration using the **direct Supabase database URL**, not the Hyperdrive URL:

   ```powershell
   npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
   ```

   Prisma loads the local `.env` file. Never paste its contents into chat or commit it.

3. Add the owner setup secret:

   ```powershell
   npx wrangler secret put OWNER_SETUP_SECRET --config apps/api/wrangler.jsonc
   ```

4. Set `CORS_ORIGIN` in the Worker dashboard (Settings > Variables and Secrets) to the frontend's exact origin.

## Verify and deploy

After installing dependencies, regenerate Prisma Client because the schema now uses the engine-less `client` engine required by the PostgreSQL driver adapter:

```powershell
npx prisma generate --schema apps/api/prisma/schema.prisma
```

From the repository root, run:

```powershell
npm test
npm run build:web
npm run build:api
npm run typecheck
npm run build:worker
```

Only after all checks pass:

```powershell
npm run deploy:api
```

Then verify:

```powershell
Invoke-RestMethod https://mybudget-api.<your-workers-subdomain>.workers.dev/api/health
```

A healthy response must report `status: ok` and `database: connected`.

## Important

- Do not deploy until the Worker dry-run bundle succeeds.
- Do not run `prisma migrate reset`, `db push --force-reset`, or destructive SQL.
- Do not put Supabase credentials in Wrangler `vars`, source files, frontend environment variables, or Git.
- The current ZIP included a `.env` file. It was deliberately excluded from the returned archive and was not read. Rotate credentials from that file if it contained live secrets.
