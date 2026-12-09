# Supplier Data Agent

A React + Vite procurement workspace for supplier records and purchase history, connected to Supabase.

## Current first release
- Email/password sign-in and account creation through Supabase Auth
- Supplier directory for manufacturers, distributors, dealers, traders, fabricators and job-work vendors
- Purchase register with item specification, quantity, INR unit rate, GST, PO/invoice references and lead time
- Search across saved suppliers and purchase history
- Coimbatore, Tamil Nadu as the default operating location

## Local development
1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` using your Supabase Project URL and publishable key.
3. Run `npm install`.
4. Run `npm run dev`.

## Cloudflare Pages
- Framework preset: Vite
- Build command: `npm run build`
- Build output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

Never put a Supabase service-role or secret key in frontend code or Pages build variables.

## Database
The app expects the `suppliers` and `purchases` tables created in the Supplier Data Agent Supabase project. The app uses the existing Row Level Security policies and authenticated user session.

## Not yet included
Live web supplier discovery, automatic ready-stock confirmation, maps/distance routing, file attachments, CSV export and AI API integration are later phases. The app must not imply that supplier stock or prices are verified unless a user records that verification.

Deployment target: Cloudflare Pages (`supplier-data-agent.pages.dev`).
