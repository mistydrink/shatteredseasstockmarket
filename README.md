# Shattered Seas Stock Market

```
npm run dev
npm test
npm run logins
```

`npm run dev` serves the market on http://localhost:3000 and keeps its data in `.data/market.json`.

`npm run logins` replaces every password and writes the new ones to `logins.txt`, which git ignores.

On Vercel, connect an Upstash Redis database so `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set.
