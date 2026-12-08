# Building StreamDrop as a Native Android / iOS App

StreamDrop works as **both**:
1. **1-Tap Installable PWA App** (Android Chrome, iOS Safari "Add to Home Screen", macOS/Windows Desktop) — zero app store needed, auto-updates on every open.
2. **Native Android (`.apk` / `.aab`) & iOS App** via **Capacitor** (configured in [`../capacitor.config.json`](../capacitor.config.json)).

---

## Option 1: Install Instantly as an App (PWA)

Deploy StreamDrop to Vercel or Render (1-click in root `README.md`), open your live URL on your phone, and tap **Get App / Install App**:
- **Android (Chrome / Edge / Brave)**: Tap **Install App** (or `⋮ → Install app`). Installs as a fullscreen standalone app with launcher shortcuts.
- **iPhone / iPad (Safari)**: Tap **Share** (`↑`) → **Add to Home Screen** → **Add**.

---

## Option 2: Build a Native Android APK or iOS App (Capacitor)

### 1. Deploy your live API backend first
Deploy this repo to **Vercel** or **Render** (free) so you have a live HTTPS URL, e.g. `https://streamdrop-ott.vercel.app`.

### 2. Install Capacitor tooling locally
```bash
npm run app:setup
```

### 3. Point the native app at your live StreamDrop URL (recommended)
Edit `capacitor.config.json` and add `"url": "https://your-streamdrop-url.vercel.app"` inside `"server"` (or configure the API Base URL inside StreamDrop's **Settings** modal for a bundled offline shell).

### 4. Generate Native Android / iOS Projects
```bash
# Android (requires Android Studio / JDK 17+)
npm run app:android
# Opens Android Studio -> Build > Build APK(s) or Generate Signed Bundle (.aab)

# iOS (requires macOS + Xcode)
npm run app:ios
# Opens Xcode -> Product > Run / Archive
```

After any web UI changes, sync them into the native wrapper with:
```bash
npm run app:sync
```

---

## Option 3: Google Play Store Android APK via Bubblewrap (TWA)

If you prefer a lightweight Trusted Web Activity APK wrapping your deployed Vercel/Render PWA:
```bash
npx @bubblewrap/cli init --manifest https://your-streamdrop-url.vercel.app/manifest.webmanifest
npx @bubblewrap/cli build
```
