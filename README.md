# ECV Edu Center - Student Registration

The existing 90-minute lesson slide deck is kept in `index.html`. Student accounts use Supabase Auth and a shared Supabase profile table. `auth-v2.js` calls the Node/Express API in `server.js`, which sends registration notifications to the admin inbox and a confirmation email to each student.

## Set up Supabase

1. Create a Supabase project.
2. Run `supabase-schema.sql` in the Supabase SQL Editor. It creates the student profile and free-class registration tables.
3. In Project Settings > API, copy the project URL, anon/public key, and service-role key.
4. Keep the service-role key private. It must only be configured on the backend, never in frontend files or GitHub.

## Configure email

The API sends registration notifications to `ADMIN_EMAIL`; it does not email student passwords. On Render, use Resend over HTTPS: verify `ecv.edu.vn` in Resend, publish the DNS records Resend provides, then set `RESEND_API_KEY` and `EMAIL_FROM` in Render. Use `ECV Edu Center <contact@ecv.edu.vn>` as the sender and `ecveducenter@gmail.com` as `ADMIN_EMAIL`. Keep the API key only in Render or the ignored local `.env`, never in Git or chat.

The API can fall back to SMTP when `RESEND_API_KEY` is not set. If a registration email fails, check the service logs for the provider error code and response.

## Run locally

Use Node.js 20 or newer:

```bash
npm install
Copy-Item .env.example .env
# Fill in .env with your Supabase, frontend URL, and SMTP settings.
npm run dev
```

The API starts at `http://localhost:3000`. Serve the frontend with a local static server on port 5500 (for example `npx serve -l 5500 .`). On localhost, the frontend automatically uses the local API; the GitHub Pages site uses the deployed Render API.

## Deploy

GitHub Pages can host the frontend but cannot run `server.js`. This repository includes `render.yaml` for a Render Blueprint deployment:

1. In Render, choose **New > Blueprint**, connect this repository, and let Render load `render.yaml`.
2. Enter the requested Supabase URL, publishable key, secret key, and rotated SMTP credential in Render's environment prompt. Do not put them in GitHub.
3. Deploy and verify `https://YOUR-API/health` returns `{ "ok": true, ... }`.
4. The frontend is configured to use `https://ecv-student-api.onrender.com` outside localhost.
5. Add the GitHub Pages URL to Supabase Authentication > URL Configuration (Site URL and Redirect URLs).

`APP_URL` accepts a comma-separated list of allowed frontend origins. The API also allows `http://localhost:5500` and `http://127.0.0.1:5500` for local testing.

## Account behavior and security

- Registration requires consent and a password of at least 8 characters.
- Login, profile reads/updates, and password-reset email requests are handled by the API and Supabase.
- `POST /api/class-registration` stores free-class registration requests in `class_registrations`; the current slide-deck page does not yet include a form that calls this endpoint.
- The new auth flow stores only the Supabase access token and profile, not passwords or a student directory; the API verifies the token before returning or updating a profile.
- Existing accounts stored in the old browser-only localStorage are not migrated. Students need to register again; passwords are never migrated or sent by email.
- Password recovery sends a Supabase reset link. A dedicated page to accept a new password after opening the link should be added before enabling password recovery in production.
- Do not commit `.env`, the Supabase service-role key, or a Gmail App Password. Do not collect or email student passwords.
- Test registration, duplicate email handling, login, profile updates, SMTP delivery, and password-reset emails before public launch.
