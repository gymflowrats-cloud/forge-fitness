# Forge cloud sync (Supabase)

Optional. Without these settings the app builds and works exactly as before, offline-first, with the Cloud sync screen hidden.

## How it works

- **On the phone** every save to a synced table goes through one interceptor (`src/db/syncLayer.ts`). It stamps
  `updatedAt` (ISO UTC) and adds the record to a local outbox. Deletes really delete the row and leave a tombstone
  in a local log, so no screen has to filter "deleted" rows.
- **Push** sends queued records to `forge_records` in batches. A queued record is removed only after Supabase accepts it.
- **Pull** fetches rows whose `server_updated_at` is newer than the last pull and applies each one if it is newer than
  the copy on the phone. Pulled rows are never re-queued.
- **When**: on app start, when the phone comes back online, when the app returns to the foreground, and 5 seconds after
  any change. Failures retry with backoff (10 s → 15 min) and only show in Settings → Cloud sync.
- **First sign-in on a device** downloads the account's data first, and the cloud copy wins for every record
  that exists in both places, so a fresh phone's default profile or empty weekly schedule can never overwrite real
  data. Then only records the cloud doesn't have yet (for example workouts logged before signing in) are uploaded.
  Rows the app creates automatically (exercise library, empty weekday slots) are never uploaded unless you change them.
  On a fresh device, onboarding offers sign-in first, and an existing account skips creating a profile.

- **One local database per account** (`src/db/accounts.ts`). Each database records its owner, and syncing refuses to run
  for anyone else, so two people on one phone never mix. The original database (`forge`) belongs to whoever synced it.
  Signing in opens that person's database (the app reloads); if the phone has data without an account, Forge asks whether
  to add it or keep it separate, and uploads nothing until that's answered. Signing out keeps the database on the phone,
  closed, with unsent changes still queued. A session that expires by itself leaves the database open.

- **Today's automatic workout** (made from the weekly schedule) stays on the device until you change something in it;
  then the whole workout uploads. If another device's workout for that day arrives first, the untouched one is dropped.

### Conflict rule: last write wins

After the first sign-in, each record carries `updated_at` (the time it was changed on the device). When two devices change the same record,
the change with the later `updated_at` wins, on the server (SQL trigger) and on each phone. A deletion is a change
too: a later edit beats an earlier deletion and vice versa. Phone clocks should be set automatically.

### What syncs

profile, exercises, templates, weekSchedule, workoutSessions, sessionExercises, sets, foods, foodLogs, mealCombos,
water, bodyWeights, measurements, wearableDays, coachMessages, and settings except device/secret keys
(`geminiKey`, `proxyUrl`, `googleClientId`, `lastHealthSync`, `healthErrors`, `lastPushSync`, `dismissed`,
`seenAchievements`, `backupReminderSnoozedAt`).

Never synced: photos (profile and check-in pictures stay on each phone; their ids still sync), sample data
(`demo-…` ids), and the built-in exercise library seeding.

## Setup

1. **Create a project** at supabase.com (free tier).
2. **Run the SQL**: Dashboard → SQL Editor → paste [`schema.sql`](schema.sql) → Run.
   The read-only viewer policy at the bottom is commented out; fill in its two placeholders and run it separately when ready.
3. **Auth URLs**: Authentication → URL Configuration → Site URL `https://gymflowrats-cloud.github.io/forge-fitness/`,
   and add the same URL under Redirect URLs (plus `http://localhost:5173/` for local testing).
4. **Accounts**: see [Accounts setup](#accounts-setup) below for emails, email confirmation and Google.
5. **App settings** (Dashboard → Project Settings → API): copy the Project URL and the anon / publishable key.
   - **Deployed site**: GitHub repo → Settings → Secrets and variables → Actions → **Variables** tab →
     add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then push to `main` (or re-run the deploy workflow).
   - **Local dev**: create `.env.local` in the repo root (git-ignored) with the same two lines:
     ```
     VITE_SUPABASE_URL=https://xxxx.supabase.co
     VITE_SUPABASE_ANON_KEY=...
     ```
   The anon key is meant to be public; Row Level Security is what protects the data. **Never** put the
   `service_role` key in the app, the repo, or GitHub.
6. **Sign in**: Settings → Cloud sync → Create account / Sign in. Existing data uploads automatically.
   Check Dashboard → Table Editor → `forge_records`.

## Accounts setup

Order matters: finish email (1–4) before Google (5).

1. **Delete account**: run the `delete_my_account` part of [`schema.sql`](schema.sql) in the SQL Editor (running the whole file
   again is also safe).
2. **Email sending**: Supabase's built-in email sends 2 an hour, only to the project's team members. Add your own under
   Authentication → Emails → SMTP Settings. A Gmail account works without owning a domain:
   turn on 2-Step Verification, create an app password (myaccount.google.com/apppasswords), then use host `smtp.gmail.com`,
   port `465`, username and sender = the Gmail address, password = the app password. Never put it in this repo.
3. **Email templates** (Authentication → Emails → Templates). Forge asks for a code, because on iPhone a link opens Safari
   and not the installed app. Links still work if the templates aren't changed.
   - *Confirm sign up*: `<h2>Welcome to Forge</h2><p>Your code is:</p><h1>{{ .Token }}</h1>`
   - *Reset password*: `<h2>Forge password reset</h2><p>Your code is:</p><h1>{{ .Token }}</h1><p>Didn't ask for this? Ignore this email.</p>`
4. **Turn on "Confirm email"** (Authentication → Sign In / Providers → Email). Needed before Google and before anyone else joins:
   Google sign-in joins the account with the same email, so nobody may own an address they haven't proved is theirs.
5. **Google**: in Google Cloud, make a separate project from the Fitbit one. Set the audience to External and publish it (only the
   basic email/profile/openid scopes, so no review). Create an OAuth client of type *Web application* with JavaScript origin
   `https://gymflowrats-cloud.github.io` and redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste its client
   ID and secret into Supabase → Authentication → Sign In / Providers → Google and enable it. The button appears in Forge by itself.

How it behaves: changing a password signs other devices out but leaves their data on them. A reset link opened in a browser changes the
password without signing that browser in. Deleting an account removes it, its records, and the copy on that phone; copies on other
phones stay until removed there.

## Checking it

Log a set while offline, go online, and the row appears in `forge_records`. Delete a food entry and its row gets a
`deleted_at` value. Sign in on a second device and the data appears there.
