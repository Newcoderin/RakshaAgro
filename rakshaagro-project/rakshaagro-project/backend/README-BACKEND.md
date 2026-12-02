# RakshaAgro Backend

This folder contains the Express + Supabase API only:
- `server.js`
- `package.json`
- `vercel.json`
- `.env.example`
- `seed.sql`
- `role-portals-migration.sql`
- setup documentation

## Deploy
Deploy this folder as the backend project to Vercel. Configure:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ALLOWED_ORIGIN` (set this to your frontend domain)

The frontend must point `API_BASE_URL` in its `app.js` to this deployed backend URL.

## Database order
1. Run the original `schema.sql` (not included in the uploaded files available for this build).
2. Run `seed.sql` only for a fresh pilot database / when appropriate.
3. Run `role-portals-migration.sql`.

Back up the database before applying SQL. Never expose the service-role key to the frontend.
