# MediCore

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env` and fill in your local MySQL details + a long `JWT_SECRET`.
3. For a fresh database, import `database.sql` once. Do not run `migration.sql` on a fresh database.
4. `npm start`
5. Open `http://localhost:3000` — the Node.js app serves both the website and API.

## Free hosting
See **DEPLOY-FREE-BANGLA.md** for the Render + TiDB Cloud Starter setup. The `render.yaml` file is included for Render Blueprint deployment. The website and API use the same domain; no separate Vercel deployment or production API URL is required.

## Important
- Free hosting has sleep/usage limits and is suitable for demos or student projects, not real patient records.
- Keep `.env`, database passwords, and JWT secrets private. Never commit them to GitHub.
- The SQL seed contains an admin password hash, not the plaintext password. No default plaintext admin password is assumed.
- A doctor who registers with a matching seeded doctor name may be linked to that profile; otherwise a new doctor profile is created.
