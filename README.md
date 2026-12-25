# Interface

This repository contains the interface components and related code for the Hayase project.

## **Building and Development**

Requires `Node 20` or above and `pnpm`. VSCode is recommended.

```js
pnpm i // to install
pnpm run dev // to develop
pnpm run build // to build
pnpm run sync && pnpm run lint && pnpm run gql:check && pnpm run check // to test
```

> [!IMPORTANT]
> The developer(s) of this application does not have any affiliation with the content providers available, and this application hosts zero content.

## **AniFlow stream source (deployment)**

Playable streams are resolved through a self-hosted [AniFlow-API](https://github.com/betline10/AniFlow-API) instance, wired up in `src/lib/aniflowSource.ts` and registered at client boot in `src/hooks.client.ts`. The base URL is configured with an environment variable — it is **not** hardcoded in source (the only in-source default is `http://localhost:3000` for local development):

```ini
VITE_ANIFLOW_BASE_URL=https://your-aniflow-host.onrender.com
```

> [!WARNING]
> Vite bakes `VITE_*` variables into the client bundle at **build time**. On Render, set `VITE_ANIFLOW_BASE_URL` in the service's environment settings **before** building/deploying (changing it afterwards requires a rebuild to take effect). On Vercel/Netlify, set the same variable name in their dashboard env settings before building. Do not commit a real `.env` file — `.env` / `.env.*` are git-ignored.

Audio preference: set `localStorage.setItem('aniflow_audio', 'dub')` (or `'sub'`) in the browser to switch between dub/sub; defaults to `sub`. If every `/api/play` server fails, playback falls back to the direct `/meu8/ani/{id}/{episode}/{audio}?server=flow` playlist; the sample video in `src/lib/videoSource.ts` is only used if the resolver itself returns `null`.