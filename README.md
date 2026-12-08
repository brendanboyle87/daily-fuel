# Daily Fuel

Daily Fuel is a shared food log designed for the moments after a meal. Choose a favorite, tap how much was eaten, and the app calculates the consumed portion. A second caregiver sees the same log on their phone.

The installable web app tracks meals, favorites and seven completed days of history. Caregivers can edit entries, change their daily goal in Settings and export the log with its audit history. A new database starts with an empty log and no goal. Existing installations read the goal already saved in D1.

## See Daily Fuel in use

The live app requires caregiver sign-in. These recordings show the same mobile interface using fictional meals and two demo accounts. You can watch on GitHub without an account.

[Watch the 41-second narrated walkthrough (MP4)](docs/demo/daily-fuel-walkthrough.mp4) · [Phone screenshot](preview-iphone.png)

<details open>
<summary><strong>Log a partial serving and save a favorite</strong></summary>

Alex logs blueberry oatmeal for breakfast, enters 300 calories for a full bowl, and taps **¾**. The preview shows 225 calories. Checking **Save this as a favorite** makes the full serving available for the next meal.

![Alex logs three quarters of a 300-calorie bowl of oatmeal, saves it as a favorite, and sees 225 calories in Today.](docs/demo/log-a-portion.gif)

</details>

<details>
<summary><strong>Reuse a favorite on a second phone</strong></summary>

Morgan opens **Favorites → Use**, chooses lunch and taps **½**. Alex taps **Refresh** on the first phone and sees both caregivers’ entries. Breakfast and lunch now total 375 calories.

![Morgan uses the saved oatmeal for a 150-calorie lunch. Alex refreshes and sees both attributed entries in the shared log.](docs/demo/share-a-favorite.gif)

</details>

<details>
<summary><strong>Review a completed week and export the log</strong></summary>

**7 days** shows the seven completed days before today. In the sample week, the daily average is 2,000 calories and three days reached the demo goal. **Settings → Export** downloads a JSON backup with entries, favorites, the saved goal and the audit history.

![The seven-day chart displays the fictional week and its summary, followed by a successful export from Settings.](docs/demo/review-and-export.gif)

</details>

## Run locally

Install Node.js 22.13 or newer and run these commands from the repository root.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Open the localhost URL printed by Wrangler. Local development uses a simulated caregiver identity and a local D1 database. Set a goal under **Settings** if you want to see progress toward a target. The screenshot uses fictional entries.

```sh
npm test
npm run build
```

## Deploy your own instance

1. Copy `wrangler.jsonc` to `wrangler.private.jsonc`. Use your own Worker name, D1 database name and ID, and intended production route. The all-zero ID in the public file is for local emulation. For an existing installation, copy its current configuration into the ignored file and keep its Worker, D1 database and bindings.
2. Run `npx wrangler login` for the intended account. For a new database, create it with Wrangler and run `npm run db:migrate:remote` after setting its ID. That command uses the private config. Review pending migrations before applying them to an existing database.
3. Protect the production hostname using a Cloudflare Access self-hosted application. Allow only the intended caregivers and keep preview URLs disabled. Retain the existing Access policy when updating a deployed instance.
4. Run `npm run deploy:check` to verify the private target, then `npm run deploy` to publish. Configure the following Worker secrets for a new instance. Existing instances keep the secrets stored in Cloudflare.

```sh
npx wrangler secret put CF_ACCESS_TEAM_DOMAIN --config wrangler.private.jsonc
npx wrangler secret put CF_ACCESS_AUD --config wrangler.private.jsonc
npx wrangler secret put ALLOWED_EMAILS --config wrangler.private.jsonc
```

Use the team's Access hostname, the Access application's audience tag and a comma-separated allowlist of caregiver email addresses. Keep `ENVIRONMENT` set to `production` for hosted deployments. The Worker verifies the signed token and allowlist before accessing D1. A signed-out visit should redirect to Access. After signing in, verify that both phones can see a test entry.

## Data and backups

The Worker serves the app shell and stores log entries, favorites, settings and audit events in D1. The service worker caches static assets and excludes API responses. Phones refresh when the app returns to the foreground and every 30 seconds while visible. Changes require a network connection.

Use **Settings → Download JSON backup** to export records. Keep exports and Wrangler's local database outside version control. To install on iPhone, open your protected URL in Safari and choose **Share → Add to Home Screen**.
