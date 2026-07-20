# Campaign Pulse

A one-page "morning pulse" for your ad accounts, built with Next.js (App Router) and the [Synter TypeScript SDK](https://www.npmjs.com/package/@synterai/sdk-js).

One server-rendered page shows:

- Your enabled campaigns across connected platforms
- Last-7-days performance totals (spend, impressions, clicks, conversions)
- A daily spend sparkline (inline SVG, no chart library)

## How it works

The page is a React Server Component (`src/app/page.tsx`) that calls the data layer in `src/lib/synter.ts` on every request:

```ts
const synter = new Synter(process.env.SYNTER_API_KEY!);

await Promise.allSettled([
  synter.campaigns.list({ status: 'ENABLED' }),
  synter.analytics.getPerformance({ date_range: 'LAST_7_DAYS' }),
  synter.analytics.getDailySpend({ days: 7 }),
]);
```

The SDK returns `Promise<Record<string, unknown>>`, so the data layer normalizes the payloads defensively and each of the three calls degrades gracefully if it fails.

## Security: the API key never reaches the browser

`SYNTER_API_KEY` is a secret. This app only reads it inside server code (a server component and its imports). It is deliberately not prefixed with `NEXT_PUBLIC_`, so Next.js will never inline it into the client bundle. Never call the Synter SDK from client components or expose the key in browser code.

## Run it

```bash
npm install
cp .env.example .env.local   # then paste your key from syntermedia.ai/developer
npm run dev
```

Open http://localhost:3000.

Without a key, the page renders a setup notice instead of data. The page opts out of static prerendering (`export const dynamic = 'force-dynamic'`), so `npm run build` also works with no key and makes no API calls at build time.

## Get an API key

Create one at [syntermedia.ai/developer](https://syntermedia.ai/developer). Keys look like `syn_...`.
