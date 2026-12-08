# Demo instance

How to leave a running instance of a branch for the user to try.

1. Set up the worktree as described under **Checks** in `AGENTS.md`. The
   `.env` needs a working AI provider key.
2. Pick a free port (`ss -ltn`); other sessions may already hold 3000 or 3100.
   Give the demo its own database under the gitignored `.tmp/`:

   ```bash
   export DATABASE_URL=file:./.tmp/demo.sqlite BASE_URL=http://localhost:3100
   export FETCH_DENIED_NETWORKS=none   # only for a local feed, see step 4
   pnpm exec prisma migrate deploy
   pnpm dev -p 3100 > "${TMPDIR:-/tmp}/demo-3100.log" 2>&1   # in the background
   ```

   `BASE_URL` must match the port, or sign-in redirects break.

   Keep the log outside the project. `next dev` watches the whole project,
   gitignored `.tmp/` included: a log there changes with every request, and
   each change reloads every open page, which requests again, so the pages
   reload endlessly.

   For a demo the user opens on another device, such as a phone, serve it at
   the machine's network address (`hostname -I`) and set `BASE_URL` to that
   address instead of `localhost`. Run a production build there, not
   `next dev`: it blocks its dev resources for pages opened from any origin
   but `localhost` (see `allowedDevOrigins`), so the page never hydrates and
   sign-in fails.

   ```bash
   export BASE_URL=http://<address>:3100
   pnpm build
   pnpm start -H 0.0.0.0 -p 3100 > "${TMPDIR:-/tmp}/demo-3100.log" 2>&1   # in the background
   ```

   `next start` warns that it does not work with `output: "standalone"`; the
   demo runs regardless. Links in a demo feed (step 4) that the user should
   open from the device need the same address too.

3. Create the account: the first user who signs up becomes admin.

   ```bash
   curl -c .tmp/cookies -H 'Content-Type: application/json' \
     -d '{"name":"Demo","email":"demo@example.org","password":"password"}' \
     http://localhost:3100/api/auth/sign-up/email
   curl -c .tmp/cookies -H 'Content-Type: application/json' \
     -d '{"email":"demo@example.org","password":"password"}' \
     http://localhost:3100/api/auth/sign-in/email
   ```

   Hand over the credentials only after the sign-in call succeeds.

4. For feed content that costs no AI calls, serve an RSS file from `.tmp/` with
   `python3 -m http.server`, its log also outside the project, and subscribe
   to it. The app refuses to fetch from localhost unless the server runs with
   `FETCH_DENIED_NETWORKS=none`; set it only on a demo instance. A feed with
   articles triggers lead generation through the configured provider.
