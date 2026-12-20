# workout

An AI workout tracker and coach that you run yourself. Log a workout by typing or talking ("bench 80 kg, 3 sets of
8"), in English or Hebrew. See your progress per exercise, and get a daily plan and an evening review from a coach that
knows your history. You can also log food (in words or from a photo) and bodyweight, and keep physique photos.

The coach runs on **your own Claude plan** (Pro or Max) through Claude Code, on your own server. There are no API keys
and no shared server. Your data stays in one folder on your machine.

## What you need

- A machine that stays on, with [Docker](https://docs.docker.com/get-docker/): a home server, a small VPS or a
  Raspberry Pi (64-bit).
- A Claude Pro or Max subscription.

## Set up (about 5 minutes)

1. Get the files and start the app:

   ```sh
   git clone https://github.com/TomCohenDev/workout-coach.git
   cd workout-coach
   docker compose up -d
   ```

2. Open `http://<your machine>:8080` in a browser. The app asks for a **setup code**. This stops anyone else who
   reaches a fresh copy from claiming it. The code is in the server log:

   ```sh
   docker compose logs app
   ```

3. Create your account: an email (used only as your sign-in name) and a password.

4. Connect Claude. Make a token with either of these, then paste it into the app:

   ```sh
   claude setup-token                              # on any computer with Claude Code
   docker compose exec app claude setup-token      # or on the server, with nothing to install
   ```

   It opens a Claude page in your browser. Approve it, and the token is printed. The app checks that it works.

5. Pick your timezone and the hours your coach writes the day's plan and reviews your day. Then tell your coach about
   your goals.

You can change all of this later in **Me → This copy**.

## Use it from your phone

Open the app from your phone and add it to your home screen. To reach it away from home, put it behind one of these.
Don't expose port 8080 to the internet over plain HTTP.

- **[Tailscale](https://tailscale.com/)** (easiest, private): install it on the server and your phone, then open
  `http://<server's tailscale name>:8080`.
- **[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)**: point a
  hostname at `http://localhost:8080`. You get HTTPS without opening ports.
- **[Caddy](https://caddyserver.com/)** with your own domain: `workout.example.com { reverse_proxy localhost:8080 }`.

Behind Caddy or a tunnel, add `TRUST_PROXY=172.16.0.0/12` to `.env` (see `.env.example`). The app then sees each
visitor's real address, so the login limit (10 wrong passwords per 15 minutes) applies per visitor, and sign-in cookies
are marked HTTPS-only. Without it, everyone behind the proxy shares one limit.

## Backups

Everything is in the `data` folder next to `compose.yml`: the database (`workout.db`) and photos (`media/`). Copy
that folder somewhere safe. For a consistent copy while the app runs:

```sh
docker compose exec app node -e "new (require('better-sqlite3'))('/data/workout.db').backup('/data/backup.db')"
```

## Update

```sh
docker compose pull && docker compose up -d
```

## Forgot your password

```sh
docker compose exec app node dist/reset-password.js you@example.com
```

Type the new password. This also signs you out on every device.

## How the AI is used

Every AI step (reading your log, the daily plan, food estimates, the evening review) runs Claude Code on your server
with your login. It counts against your plan's usage like any Claude Code session. Opus gives the best answers. If you
hit your plan's limits, switch to Sonnet in **Me → This copy**. While Claude is unavailable, messages are saved and
handled when it's back.

Use your own login for your own copy. Don't share a token. Using your subscription this way is covered by
[Anthropic's terms](https://www.anthropic.com/legal/consumer-terms): read them for your plan.

## Optional settings

Copy `.env.example` to `.env` to fix any of these on the server, where the app then shows them read-only:
`TZ_NAME`, `COACH_HOUR`, `REVIEW_HOUR`, `CLAUDE_CODE_OAUTH_TOKEN` and `TRUST_PROXY`.

## Development

```sh
npm ci && npm --prefix web ci
npm test
DEV_USER_EMAIL=me@local npm run dev     # signs in loopback requests as me@local
npm --prefix web run dev                # web app with hot reload
```

## License

[MIT](LICENSE)
