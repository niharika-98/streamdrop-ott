# StreamDrop — Live India OTT Releases (PWA)

**StreamDrop** is a full-stack Node.js / Express Progressive Web App (PWA) tracking live daily India OTT movie and web series drops across **9 Indian streaming platforms** in **Telugu, English & Hindi**, ordered **newest release date & time (IST) first**.

### Tracked India OTT Platforms
Netflix · Prime Video · JioHotstar · Aha · ZEE5 · SonyLIV · ETV Win · Sun NXT · Apple TV+

---

## Key Features

- **Live Daily India OTT Drops on Every Open (Zero API Keys)**:
  - Queries JustWatch GraphQL (`https://apis.justwatch.com/graphql`, `country: IN`, `newTitles` by IST date, up to 100/day + regional India supplements) live with strict `Cache-Control: no-store` headers and Service Worker `/api/*` cache bypass.
  - Returns exact direct OTT title URLs (`standardWebURL`) alongside OS-aware **native app URI / Android Chrome Intent fallbacks**.
- **Strict Last-2-Years Only & Dual Sorting**:
  - Automatically hides old catalog re-uploads — only movies and web series **released within the last 2 years AND launched on India OTT** are shown.
  - Sort by **OTT Launch (IST)** (newest IST drop date & time first) OR **Movie/Series Release Date** (newest theatrical/original release date first), with both dates shown on every card and timeline entry.
- **Installable Mobile & Desktop App + Native Android/iOS Wrapper**:
  - Full standalone PWA with mobile bottom tab bar, launcher shortcuts, 1-tap Android/Chrome install + iOS Safari "Add to Home Screen" modal.
  - Includes [`capacitor.config.json`](capacitor.config.json) and [`mobile/README-MOBILE-APP.md`](mobile/README-MOBILE-APP.md) to build native Android `.apk`/`.aab` and iOS apps (`npm run app:setup && npm run app:android`).
- **Poster Grid + Day-by-Day Timeline Views**:
  - Switch seamlessly between a responsive Poster Grid and a chronological Day-by-Day Timeline grouped by OTT Launch Date (IST) or Movie Release Date.
- **Direct App Launch Toggle, Watchlist & URL-Synced Filters**:
  - Native OTT app launcher toggle, persistent local Watchlist, and bi-directional URL sync (`view`, `sort`, `lang`, `platform`, `type`, `days`, `q`, `watchlist`, `directApp`, `title`).
- **Share with Friends Modal + Per-Card Share**:
  - Share either a filtered live view or any individual release card via **WhatsApp**, **Telegram**, **Native Web Share**, or **Copy Link**.
- **Optional TMDB API Key Settings**:
  - Works out of the box with zero keys. Optionally enter a free TMDB v3 API key or v4 Read Access Token in Settings to enable extra **ETV Win** India watch-provider discovery, YouTube trailers, and enhanced metadata.

---

## 1-Click Free Hosting

### Deploy on Vercel
Includes [`vercel.json`](vercel.json) and serverless Express adapter [`api/index.js`](api/index.js):

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fniharika-98%2Fstreamdrop-ott)

### Deploy on Render
Includes [`render.yaml`](render.yaml) (Free Node.js Web Service in Singapore region with `/api/health` check):

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/niharika-98/streamdrop-ott)

---

## Local Development

```bash
npm install
npm start
# Open http://localhost:3000
```

Optional environment variable:
- `PORT` (default `3000`)
- `TMDB_API_KEY` (optional server-side TMDB v3 key or v4 Read Access Token)

## Architecture

```text
streamdrop-ott/
├── api/index.js              # Vercel serverless Express adapter
├── server.js                 # Node.js server entry (local & Render)
├── vercel.json               # Vercel rewrites & no-store API headers
├── render.yaml               # Render 1-click free Blueprint
├── src/
│   ├── app.js                # Express app & API routes (/api/releases, /api/tmdb/verify, /api/health)
│   ├── config/platforms.js   # 9 India OTT configs + direct URL & native URI/Intent builders
│   ├── services/
│   │   ├── justwatch.js      # Live JustWatch GraphQL daily India fetcher
│   │   ├── tmdb.js           # Optional TMDB verification, ETV Win discovery & enrichment
│   │   └── releases.js       # Telugu/English/Hindi classifier & newest-IST-first sorter
│   └── utils/ist.js          # IST (UTC+05:30) date/time utilities
└── public/
    ├── index.html            # Semantic PWA shell
    ├── manifest.webmanifest  # PWA manifest
    ├── sw.js                 # Service Worker (network-only for /api/*)
    ├── css/styles.css        # Cinema-editorial design system
    ├── icons/                # SVG + 192px & 512px PNG app icons
    └── js/                   # Modular client app, Direct App launcher & Share controller
```
