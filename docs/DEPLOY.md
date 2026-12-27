# Putting the site live

You need a [Supabase](https://supabase.com) project, a [Vercel](https://vercel.com) account and Node 22 or newer. Free plans are enough. An AI key is optional. It takes about 15 minutes.

## 1. The database

In Supabase, open **SQL Editor** and run the files in `db/migrations` in number order.

| File | What it adds |
|---|---|
| `001_tables` | Every table. They live in a schema of their own, `krikbuzz`, so another app can share the project |
| `002_seed` | Four invented teams, the `demo` match, and the secrets that sign logins and internal calls, made at random |
| `003_scoring` | The laws of cricket. Every ball is scored by `record_ball`, whoever sent it |
| `004_simulator` | The demo. It decides what each ball does, then scores it the same way |
| `005_scoring_desk` | Scoring by hand: undo, rain, free hits, retired hurt |
| `006_fans` | Predictions and rate limits |
| `007_website` | Webhooks, status checks, deleting for good, and tidying up |
| `008_supabase` | The timers that keep the demo going with nobody watching, and a login for the website that can reach the `krikbuzz` tables and nothing else. It has no password yet |

To change something later, add a file with the next number. Never edit one that a live database has already run.

Check that the match is running. Run this twice, a few seconds apart. The number goes up:

```sql
select last_seq from krikbuzz.matches where id = 'demo';
```

## 2. The site

```sh
npx vercel login
npx vercel link
npm run secrets -- postgres://krikbuzz_app.<project ref>@<pooler host>/postgres
npx vercel --prod
```

The project ref and the pooler host are in Supabase under **Connect**, in the transaction pooler address.

`npm run secrets` makes a new password for `krikbuzz_app` and shows you one line of SQL to run. The line holds only a scrambled form of the password, which can check it but not reveal it. Press Enter once you have run the line. The script tries the login, then sends the two database addresses and the keys in your `.env` to Vercel. Nothing secret is printed or saved.

Once the site is up it tells the database its own address, so wicket alerts and status checks know where to call.

If you connect the GitHub repository to the Vercel project, every push to `main` goes live by itself.

### Settings

Set these under **Settings, Environment Variables** in Vercel if you'd rather do it by hand. [.env.example](../.env.example) explains each one.

| Name | Needed? | What it is for |
|---|---|---|
| `DATABASE_URL` | Yes | Short queries. The transaction pooler, port 6543 |
| `DATABASE_URL_SESSION` | Yes | Hearing about each ball. The session pooler, port 5432 |
| `GEMINI_API_KEY`, `GROQ_API_KEY` or `AI_GATEWAY_API_KEY` | One is enough | Commentary, answers, summaries and moderation. With two, one covers for the other |
| `AI_DAILY_CALLS`, `COMMENTARY_BATCH_MS` | No | How fast to spend the AI's free quota |
| `REDIS_URL` | No | Many instances. Without it, Postgres carries the messages |
| `GOOGLE_CLIENT_ID` and three more | No | "Log in with Google" and "Log in with GitHub" |

## 3. The logins

Sign up on the site with your own address, then make yourself the owner:

```sql
update krikbuzz.users set role = 'owner' where email = 'you@example.com';
```

For the two public test logins, sign up with the addresses and passwords in the [README](../README.md#test-logins), then mark them as shared. Nobody can change the password of a shared login.

```sql
update krikbuzz.users set shared = true where email = 'fan@krikbuzz.test';
update krikbuzz.users set shared = true, role = 'admin' where email = 'admin@krikbuzz.test';
```

## 4. Check it

```sh
npm run verify -- https://your-app.vercel.app        # the brief, line by line
npm run load -- https://your-app.vercel.app 50 60    # 50 fans for a minute, 10 of whom drop off and come back
```

[live.yml](../.github/workflows/live.yml) runs both from GitHub every morning and emails you if the site breaks. Put your own address in its `SITE` line.

Then by hand, in a private window: open the demo, log in as the fan, turn on wicket alerts, install the app, switch the network off and reload.

## Later

- **Publish a change.** Push to `main`, or run `npx vercel --prod`.
- **Change the database.** Add a new numbered file. Never edit one that has already run. Run it before you publish code that needs it.
- **Go back.** `npx vercel rollback` puts the previous version live in seconds.
- **Change the database password.** Run `npm run secrets` again, then publish. The old password stops working as soon as you run the new line.
- **Log everybody out.** Put a new random `jwt_secret` in `krikbuzz.config`. Every login made before it ends.
- **Keep a copy.** Supabase's free plan has [no backups to download](https://supabase.com/docs/guides/platform/backups). Studio's Data page exports any table, and `pg_dump` copies everything.

## When something is wrong

| You see | Likely reason | What to do |
|---|---|---|
| Every `/api` call answers 500 | The database address is missing or wrong | `npx vercel logs`, then `npm run secrets` again and publish |
| The page opens but no ball comes, ever | The timer has stopped | `select status, return_message from cron.job_run_details order by start_time desc limit 5;` |
| Balls come, but up to a second late | The site can't listen to the database, so it looks for news twice a second instead | Check `DATABASE_URL_SESSION` |
| No line of commentary has an AI tag | No key, or the day's quota is used up | Studio, Health shows the AI's calls and failures |
| Wicket alerts don't arrive | The database doesn't know the address, or the call failed | `select value from krikbuzz.config where key = 'site_url';` and then `select status_code, content from net._http_response order by created desc limit 5;` |
| A new page shows the old version | The offline copy is still in charge | Close every tab of the site and open it again |
