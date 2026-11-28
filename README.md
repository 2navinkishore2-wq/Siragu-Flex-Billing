# Siragu Flex Billing

Billing and business management app for **சிறகு டிஜிட்டல் பிரிண்டிங்** (Siragu Digital Printing),
பேராவூரணி, ஒட்டங்காடு · 94863 90773.

One React + TypeScript codebase runs as a **Windows desktop app** (Electron, NSIS installer) and an
**Android app** (Capacitor). Bills, customers, payments, rates and expenses are stored locally first
(so billing works offline) and mirrored per Google account to Firebase Auth + Firestore.

Version 1.0.1 · currency ₹ · Tamil + English UI and invoice.

---

## What is included

| Module | What it does |
| --- | --- |
| Dashboard | Today's sales, today's payments, outstanding, customers, monthly revenue, monthly expenses, recent bills, quick actions |
| New Bill | Customer + multi-item bill, per-item design/party name, width × height → sq.ft, unit conversion (ft/in/cm/mm), quantity, rate, discount, additional charges, advance credit, partial collection, notes |
| Customers | Create/edit/delete (history-protected), search, per-customer summary, bills, payments and ledger |
| Invoice History | Search, date range and status filters, view, edit, duplicate, cancel/restore, delete with safeguards |
| Payments | Collect against an invoice or record advance credit, delete with balance protection |
| Outstanding | Per-customer outstanding, oldest unpaid bill, aging, one-tap collection |
| Customer Ledger | Bills/payments with running balance and CSV statement |
| Products & Rates | Editable categories (Flex, Star, Vinyl, Sunpack, Frame), products with optional rate per sq.ft — **no default rates** |
| Frame Price List | Fixed prices per frame size; duplicate protection; **starts empty** |
| Expenses | Dated expenses with category, method and monthly totals, CSV export |
| Reports | Daily sales chart, product-wise sales, payment methods, six-month billed/collected/expenses, CSV export |
| Backup & Restore | Validated JSON export/import with confirmation, plus a guarded data reset |
| Settings | Business identity, invoice numbering, 15 themes, invoice paper options, logo, payment QR, thermal layout |
| About & Updates | Version, account, sync status, Electron updater / GitHub release APK check |

**Invoice output:** A4 paper with the Siragu dove logo, Tamil business name, customer block, item table
(optional rate column), discount/charges, grand total, advance, paid, balance, optional payment QR and
signature area. Export as PDF, high-resolution JPEG, print dialog, or share on mobile.

## Deliberately not included (v1.0.1)

- No inventory or wastage modules.
- No default sq.ft rates or frame prices — every rate is entered by the business.
- No camera QR scanning; the payment QR is an uploaded image with a show/hide switch.
- No automatic Bluetooth/USB printer pairing. Printing uses the system print dialog; thermal output
  depends on the driver installed on the device.
- Revenue is never labelled profit.

## Tech stack

React 18 · TypeScript · Vite 5 · React Router (hash) · Firebase Auth (Google) + Firestore ·
Electron 33 + electron-builder · Capacitor 6 · html2canvas + jsPDF · vitest.

## Getting started

```bash
npm install
cp .env.example .env      # then fill your Firebase web config
npm run dev               # http://127.0.0.1:5173
```

Without Firebase the app opens in **Preview Siragu Flex** mode: sample data held in memory only,
never saved and never synced. Sign-in is required for real billing.

See [FIREBASE_SETUP.md](FIREBASE_SETUP.md) for the project, Google provider, authorised domains
(`localhost` is required for the desktop build) and Firestore rules.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on 127.0.0.1 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Calculation regression tests (vitest) |
| `npm run build` | Typecheck + production bundle in `dist/` |
| `npm run icons` | Regenerate logo/splash/ICO/Android launcher icons from the artwork |
| `npm run electron:start` | Build and launch the desktop shell |
| `npm run dist:win` | Windows NSIS installer in `release/` |
| `npm run cap:sync` | Build and copy the web app into the Android project |
| `npm run android:release` | Gradle release build (needs your keystore) |

## Windows build

```bash
npm run dist:win
```

Produces `release/Siragu-Flex-Billing-1.0.1-Setup.exe` and `release/latest.yml`.
The packaged app serves `dist/` from a loopback HTTP server (`http://localhost:<port>`) because
Google sign-in cannot complete on a `file://` origin.

Publishing updates needs `GH_OWNER` (repository owner) and `GH_TOKEN`:

```bash
GH_OWNER=your-account GH_TOKEN=... npm run dist:win:publish
```

`electron-builder.yml` publishes to the GitHub repository `siragu-flex-billing` and writes
`latest.yml`, which `electron-updater` uses for in-app updates.

## Android build

The native project in `android/` is already generated from `capacitor.config.ts`.

```bash
npm run icons            # regenerate + copy launcher icons into android/…/res
npm run cap:sync
cd android && ./gradlew assembleDebug
```

The debug APK is at `android/app/build/outputs/apk/debug/app-debug.apk`.
Requires JDK 17 and an Android SDK with platform 34 + build-tools 34. If Gradle reports a
missing SDK, check that `android/local.properties` contains `sdk.dir=` with forward slashes.

For a release APK create a keystore and configure `android/keystore.properties`:

```properties
storeFile=../siragu-release.keystore
storePassword=...
keyAlias=siragu
keyPassword=...
```

Then `npm run android:release`. Install updates over the existing app with the **same signing key**
so Android keeps the data.

## Interface (1.0.1)

The layout follows the Kalai Digital reference while keeping the Siragu identity:

- **Workspace** — Dashboard, New Bill, Bill History, Customers (with Outstanding and Customer
  Ledger tabs). **Management** — Products & Rates, Payments, Expenses, Reports. **System** —
  Settings (General, Appearance, Backup & Restore, About & Updates).
- The sidebar footer shows cloud sync status, the detected printer, the Google profile photo,
  name, email and a logout button.
- New Bill is a three-section counter flow: customer & date, product tabs
  (Flex | Star | Vinyl | Sunpack | Frame | Custom), payment, plus a sticky summary.
- Products & Rates is one page: four ₹/sq.ft rate cards, the frame availability panel and the
  frame price table. The old `/frames` route redirects here; `/backup` and `/about` open the
  matching Settings tab.

## Built artifacts

| File | Notes |
| --- | --- |
| `release/Siragu-Flex-Billing-1.0.1-Setup.exe` | Windows x64 NSIS installer (unsigned — Windows SmartScreen will warn until you add a code-signing certificate) |
| `release/latest.yml` | Auto-update manifest consumed by electron-updater |
| `release/Siragu-Flex-Billing-v1.0.1.apk` | Android debug APK (debug key; for a store/release build sign with your own keystore) |

These files stay out of git (`release/` is ignored) and are what you attach to the GitHub release.

## Data model and sync

- Local: `localStorage` key `siragu:data:<uid>` — full account state.
- Cloud: Firestore document `users/{uid}/app/main` with `{ data, updatedAt, deviceId }`.
- Merge rule: newest `updatedAt` wins; a Firestore listener applies changes from other devices.
- Money truth: **payments**. Invoice balance = grand total − sum of payments for that invoice;
  advance credit = payments with no invoice. Applying an advance writes a linked adjustment pair
  (+invoice / −pool), so cancelling or editing a bill returns the credit correctly.
- Uploaded logo/QR images are downscaled before saving to stay inside the 1 MiB Firestore document limit.

Deploy `firestore.rules` so each account can only touch its own tree:

```bash
firebase deploy --only firestore:rules
```

## Project layout

```
electron/            main + preload (window, loopback server, save/print, updater)
scripts/             icon and splash generation
src/lib/             types, calculations, formatting, themes, firebase, exporters, backup, updates
src/state/           AppContext (auth/data/sync/actions), ToastContext
src/components/      layout, UI kit, splash, login, invoice paper, invoice actions
src/pages/           the 14 modules
src/styles.css       theme variables + fixed-colour invoice paper
```

## Backup

Settings → Backup & Restore exports a JSON file with every record. Import validates the file
(schema, arrays, duplicate invoice ids, credential fields) and asks for confirmation before
replacing data. Restore is destructive by design and never silent.

## Licence

Proprietary application built for Siragu Digital Printing.
