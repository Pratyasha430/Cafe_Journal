# Pratyasha's Cafe Journal

A warm, editorial cafe discovery web app and personal coffee journal built with React, TypeScript, Google Maps Platform, and Firebase. Explore nearby cafes on an interactive map, filter by budget and mood, check bike & walking travel times, and keep private notes, custom mood tags, and visit dates in **My Favourites**.

## Features

- **Editorial Landing Experience**: Interactive fogged-window HTML5 `<canvas>` hero (supporting either the default artwork or a custom `PHOTO` URL with a warm vintage glaze) paired with seamless scroll reveal into the workspace.
- **Live Cafe Finder (Google Maps Platform)**:
  - Nearby search, area geocoding, open-now filtering, and **Budget sections** (`Under ₹300`, `₹300–₹700`, `Treat yourself`), plus `Cozy / Aesthetic`, `Top Rated (4.3+)`, and `Quiet / Study` filters.
  - Real venue photos from **Places API (New)** with author attributions and a warm parchment monogram fallback when no venue photo is available.
  - **Bike distance indicator** (`~min bike · km`) on every cafe card and map info window, plus full walking, biking, and driving routes via **Routes API**.
  - Resilient offline/quota snapshot fallback and graceful retry controls.
- **Personal Favourites Journal (`My Favourites`)**:
  - Save favourite spots with personal notes, custom mood tags (e.g., `quiet corner`, `good coffee`, `window seat`, or your own tags), visit dates, visit memories, personal ratings, and All-Time Top 3 pins.
  - Privacy & Google Places Terms compliant: Firestore (`users/{uid}/favourites/{placeId}`) stores strictly `placeId` plus user-authored notes, tags, and dates—live place names, coordinates, ratings, and photos are always fetched from Google Maps Platform.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (`Fraunces`, `Caveat`, `Work Sans` typography)
- **Maps & Places**: `@vis.gl/react-google-maps` (Maps JavaScript API, Places API (New), Geocoding API, Routes API)
- **Backend / Auth & Storage**: Express (`server.ts`), Firebase Authentication (Google + Email/Password), Cloud Firestore, Firebase Storage
- **PWA**: `vite-plugin-pwa`

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and add your domain-restricted Google Maps Platform API key:
   ```bash
   cp .env.example .env
   ```
   Set `VITE_GOOGLE_MAPS_API_KEY` in `.env`:
   - Enable these APIs in Google Cloud Console: **Maps JavaScript API**, **Places API (New)**, **Geocoding API**, and **Routes API**.
   - Restrict the key by **HTTP referrers** (websites) to your local dev URL (`http://localhost:3000/*`) and deployed production domain(s).
   - Never commit `.env` or hardcode secret keys in source files.

3. **Configure Firebase**
   Place your Firebase web project credentials in `firebase-applet-config.json` at the project root:
   - `projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, and `messagingSenderId`.
   - Enable **Email/Password** and **Google** sign-in providers in Firebase Authentication, and add your dev/production domains under **Authentication → Settings → Authorized domains**.
   - Deploy `firestore.rules` to enforce owner-only reads and writes under `users/{uid}/favourites/{placeId}`.

4. **Run the development server**
   ```bash
   npm run dev
   ```
   The app serves on `http://localhost:3000`.

5. **Build and type-check**
   ```bash
   npm run lint
   npm run build
   ```
