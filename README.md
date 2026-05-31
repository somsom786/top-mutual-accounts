# top-mutual-accounts

Find X accounts you do not follow yet, ranked by how many of your mutuals already follow them.

![Mock scan results](docs/assets/mock-results.png)

## What It Does

`top-mutual-accounts` is a small local web app for discovering high-signal X accounts near your existing network.

You enter one X handle, for example:

```text
@somsom786
```

The app then:

1. Looks up that user.
2. Fetches the accounts they follow.
3. Fetches the accounts that follow them.
4. Finds strict mutuals: accounts both followed by the user and following the user back.
5. Scans who those mutuals follow.
6. Ranks accounts the user does not already follow by mutual overlap.

The result is a list like: "Elon Musk is followed by 4 of your mutuals, and you do not follow him yet."

## Important: X API Access Costs Money

This project needs the official X API to scan live accounts. X currently describes the API as pay-per-use / credit-based. You buy credits in the Developer Console and API usage deducts credits as requests return resources.

Relevant official docs:

- [X API pricing](https://docs.x.com/x-api/getting-started/pricing)
- [Bearer tokens](https://docs.x.com/fundamentals/authentication/oauth-2-0/bearer-tokens)
- [Get following](https://docs.x.com/x-api/users/get-following)
- [Get followers](https://docs.x.com/x-api/users/get-followers)
- [Rate limits](https://docs.x.com/x-api/fundamentals/rate-limits)

At the time these docs were written, X lists `Following/Followers: Read` as a paid read resource. The exact price can change, so always check the Developer Console before running a large scan.

Large scans can get expensive because the app reads:

- The target user's following list.
- The target user's followers list.
- The following list for each mutual account scanned.

Example shape:

```text
Target follows: 4,156 accounts
Target followers: 2,892 accounts
Mutuals scanned: 30 accounts
Each mutual may follow hundreds or thousands of accounts
```

That can become many returned resources. Start with a low `X_SCAN_MUTUAL_LIMIT` while testing.

## Setup

Install dependencies:

```powershell
npm install
```

This project currently has no external runtime dependencies, but `npm install` is still safe for standard Node project setup.

Run with mock data:

```powershell
npm start
```

Open:

```text
http://localhost:3001
```

Run with live X API data:

```powershell
$env:X_BEARER_TOKEN="your_x_bearer_token_here"
npm start
```

Never commit your bearer token. Keep it in your shell environment, deployment secret store, or a local ignored `.env` file if you add dotenv later.

## Configuration

Environment variables:

| Variable | Default | Meaning |
| --- | ---: | --- |
| `PORT` | `3001` | Local server port. |
| `X_BEARER_TOKEN` | empty | X API bearer token. Without it, the app uses mock demo results. |
| `X_RELATION_LIMIT` | `10000` | Max followers/following resources fetched per account. |
| `X_SCAN_MUTUAL_LIMIT` | `30` | Max mutual accounts to scan. Lower this to control cost. |
| `X_RECOMMENDATION_LIMIT` | `50` | Max recommendations returned to the UI. |
| `X_MIN_MUTUALS` | `2` | Minimum mutual overlap required for a recommendation. |

Cost-conscious test run:

```powershell
$env:X_BEARER_TOKEN="your_x_bearer_token_here"
$env:X_SCAN_MUTUAL_LIMIT="5"
$env:X_RELATION_LIMIT="1000"
$env:X_MIN_MUTUALS="2"
npm start
```

## How Ranking Works

The scanner builds a graph like this:

```text
viewer -> follows -> accounts
viewer <- followed by <- accounts
mutuals = intersection(following, followers)
candidate = an account followed by one or more mutuals, but not already followed by viewer
```

Candidates are sorted by:

1. Number of mutuals who follow the candidate.
2. Verification signal.
3. Candidate follower count.
4. Username as a stable tiebreaker.

The app intentionally does not auto-follow accounts. It only links to their X profiles so the user can inspect and follow manually.

## API Endpoints

Local app endpoints:

```text
GET /api/status
GET /api/scan?handle=somsom786
```

`/api/scan` streams progress with Server-Sent Events:

```text
event: progress
event: done
event: scan-error
```

This lets the browser update while the backend is fetching lists and scanning mutuals.

## Current Limitations

- Protected accounts or API-inaccessible accounts may be skipped.
- X rate limits can interrupt a scan.
- Results depend on the scan cap. Higher caps find more candidates but cost more.
- A bearer token is enough for public app-only reads, but pricing/rate behavior can vary by app/account and current X policy.
- The demo screenshot uses mock data with popular account names; it is not a real scan.

## Development

Run tests:

```powershell
npm test
```

Project structure:

```text
index.html              Browser UI
styles.css              UI styles
server.js               Static server + X API scanner
src/app.js              Client-side scan UI
src/mutuals.js          Ranking and mock data
tests.js                Node/browser logic tests
tests.html              Browser test runner
docs/assets/            Documentation screenshots
```

## Security

Treat `X_BEARER_TOKEN` like a password.

- Do not paste it into source files.
- Do not commit it.
- Rotate it if it was exposed in chat, logs, screenshots, or commits.
- Use low scan limits while testing to avoid surprise API charges.
