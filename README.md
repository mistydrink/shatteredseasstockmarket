# Shattered Seas Stock Market

```
npm run dev
npm test
npm run logins
```

`npm run dev` serves the market on http://localhost:3000 and keeps its data in `.data/market.json`.

`npm run logins` replaces every password and writes the new ones to `logins.txt`, which git ignores.

## Hosting

GitHub Pages serves `docs`: Settings, Pages, deploy from `main` and `/docs`.

Logins and trades need the API in `api`, which runs on Vercel with an Upstash Redis database connected so `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set. Put its address in `BACKEND` in `docs/config.js`.
