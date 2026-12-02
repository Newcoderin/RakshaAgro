# RakshaAgro — integrated Farmer + Dealer portals

This folder combines the uploaded RakshaAgro backend with the one-login / two-dashboard update.

## Folder contents

- `server.js` — merged Express API: OTP auth, farmer profile/enquiries, dealer KYC, catalog, QR verification, Form IX PDF, and dealer orders
- `app.js`, `index.html` — frontend with Farmer and Dealer dashboard shells
- `assets/` — the existing supplied RakshaAgro logo and hero image (no new logo)
- `styles.css`, `catalog.json` — existing frontend support files
- `seed.sql` — original pilot seed data
- `role-portals-migration.sql` — additive database migration for profiles, farmers, and farmer enquiries
- `package.json`, `vercel.json` — existing backend deployment configuration

## Setup

1. Back up the current Supabase database and existing deployment.
2. Run your original `schema.sql` in Supabase SQL Editor first. The original README requires this file, but it was not included in the uploads available for this integration.
3. Run the existing `seed.sql` if this is a fresh pilot database (do not blindly rerun seed data on a live database).
4. Run `role-portals-migration.sql`.
5. Configure the Vercel environment variables from `.env.example`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ALLOWED_ORIGIN`
6. Deploy the backend folder to Vercel.
7. In `app.js`, set `API_BASE_URL` to the actual deployed API origin. It currently retains the existing project URL `https://raksha-agro.vercel.app`.
8. Host `index.html`, `app.js`, `styles.css`, `catalog.json`, and `assets/` on your frontend host. Keep the folder paths intact.

## Role behavior

- Supabase Phone OTP remains the single login mechanism.
- A new user selects Farmer or Dealer on first login.
- Existing profile roles are retained at subsequent logins.
- Farmer-only routes require the Farmer role.
- Dealer KYC registration and wholesale orders require the Dealer role.
- Wholesale orders additionally require verified dealer KYC.

## Important deployment / production checks

- This is an integration draft, not a live deployment. No Supabase SQL was executed and no Vercel deployment was performed.
- The supplied uploads did not include the original `schema.sql`; obtain that file and run it before the additive migration.
- The sample dealer in `seed.sql` has no `auth_user_id`. It will not automatically be linked to a real OTP account. Link the correct Supabase Auth UUID through a trusted admin process.
- First-login role choice currently allows a new user to request Dealer. Dealer KYC and verified status still gate ordering, but production should add an admin approval/invitation flow before granting Dealer privileges.
- The API uses the Supabase service-role key, which bypasses RLS. Review every privileged endpoint and all table policies before production.
- The Form IX PDF endpoint in the original API is retained; it should be reviewed for authorization and legal validity before issuing official documents.
- Test with separate Farmer and Dealer phone numbers, plus an existing verified Dealer account, before replacing production files.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in frontend JavaScript.
