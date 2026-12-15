# Shattered Seas Stock Market

```
npm run dev
npm test
npm run logins
npm run stamp
```

`npm run dev` serves the market on http://localhost:3000 and keeps its data in `.data/market.json`.

`npm run logins` replaces every password and writes the new ones to `logins.txt`, which git ignores.

Run `npm run stamp` before pushing changes to `docs` so browsers load the new files.

## Hosting

GitHub Pages serves `docs`: Settings, Pages, deploy from `main` and `/docs`.

Logins and trades need the API in `api`, which runs on Vercel with a Redis database connected. It reads `REDIS_URL`, or `KV_REST_API_URL` and `KV_REST_API_TOKEN` from Upstash. Put its address in `BACKEND` in `docs/config.js`.
