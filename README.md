# IPL Auction Live — Multiplayer Web Game

Real-time multiplayer IPL Auction game built with **React + Vite + Tailwind CSS + Firebase (Firestore + Anonymous Auth)**. Play with friends on phones and laptops with server-synced countdown timers, transactional bidding, retention + RTM mode, accelerated rounds, and PDF/CSV exports.

---

## 1. Firebase Setup (Free Spark Plan)

1. Go to [Firebase Console](https://console.firebase.google.com/) → **Create a project** (Google Analytics is optional).
2. **Enable Anonymous Auth**:
   - In the left sidebar: **Build → Authentication → Get started**.
   - Under **Sign-in method**, click **Anonymous**, toggle **Enable**, and **Save**.
3. **Create Firestore Database**:
   - In the left sidebar: **Build → Firestore Database → Create database**.
   - Pick a nearby region (e.g., `asia-south1` for India) and start in **Production mode**.
4. **Apply Security Rules**:
   - Go to the **Rules** tab in Firestore Database.
   - Copy the contents of [`firestore.rules`](./firestore.rules) from this project, paste it in, and click **Publish**.
5. **Register a Web App & Get Config**:
   - Click the gear icon (⚙) → **Project settings → General**.
   - Scroll to **Your apps** → click the web icon (`</>`) → give it a nickname (e.g., `ipl-auction`) → **Register app** (no need for Firebase Hosting).
   - Copy the `firebaseConfig` values.

---

## 2. Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in your Firebase config values:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   ```
3. Start the dev server (accessible on your phone over local Wi-Fi via `--host`):
   ```bash
   npm run dev
   ```

---

## 3. Deploy Free on Vercel or Netlify

### Vercel
1. Push this folder to a GitHub/GitLab repository (or use `npx vercel` from the folder).
2. In Vercel, import the repo (**Framework Preset: Vite**, build command `npm run build`, output directory `dist`).
3. Add the 6 `VITE_FIREBASE_*` environment variables in **Settings → Environment Variables**.
4. Deploy. `vercel.json` handles SPA routing automatically.

### Netlify
1. Import the repo in Netlify (build command `npm run build`, publish directory `dist`).
2. Add the 6 `VITE_FIREBASE_*` environment variables in **Site configuration → Environment variables**.
3. Deploy. `public/_redirects` handles SPA routing automatically.

> Note: After deploying, if you ever restrict domains in Firebase Auth (**Authentication → Settings → Authorized domains**), add your `.vercel.app` or `.netlify.app` domain there. (Anonymous auth works out of the box on standard domains.)

---

## 4. Player Lists & CSV Format

- Every new room starts with a **20-player built-in sample**, and in the lobby the admin can click **Use 2026-27 Pool (356)** to load the full 356-player pool (40 Indian Capped + 191 SMAT Domestic + 105 Overseas + 20 Associates), or upload any custom `.csv` / `.json` file.
- Downloadable templates in `public/`:
  - [`public/players_template.csv`](./public/players_template.csv) — minimal starter template
  - [`public/players_pool_2026.csv`](./public/players_pool_2026.csv) — full 356-player pool ready to edit (e.g., to add `previousTeam` for Mega Auction + Retentions/RTM or Plate-group domestic players)

Columns:
```csv
name,country,role,category,tier,basePrice,previousTeam
```
- **role**: `Batter`, `WK-Batter`, `All-rounder`, `Spin`, `Pace`
- **category**: `Indian Capped`, `Overseas`, `Domestic-IPL`, `Domestic-Uncapped`
- **tier**: `Marquee`, `Semi`, `Others`
- **basePrice**: optional (e.g. `2 Cr`, `75 L`, `30 L`) — if blank, filled automatically from IPL category/tier rules.
- **previousTeam**: optional 2–4 letter code (`CSK`, `MI`, `RCB`, `KKR`, `SRH`, `DC`, `PBKS`, `RR`, `GT`, `LSG`) used for Retention & RTM mode.
