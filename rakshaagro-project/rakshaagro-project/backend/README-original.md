# RakshaAgro Backend API (`rakshaagro-api`)

## Quick Setup
1. In your Supabase project's **SQL Editor**, run `schema.sql` first, then run `seed.sql` to populate the Karnal pilot hub, sample dealer, 12 SKUs, and 3 QR batches.
2. Copy `.env.example` to `.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGIN` (e.g., `https://newcoderin.github.io`).
3. Install dependencies and start the server:
   ```bash
   npm install
   npm start
   ```
4. Test endpoints locally:
   - `GET http://localhost:4000/api/health`
   - `GET http://localhost:4000/api/catalog`
   - `GET http://localhost:4000/api/verify/RA-CLR-2026-884`
   - `POST http://localhost:4000/api/kyc/form-ix` (returns downloadable PDF)
   - `POST http://localhost:4000/api/orders` (server-side 2% CD & ₹15k delivery calculation)
