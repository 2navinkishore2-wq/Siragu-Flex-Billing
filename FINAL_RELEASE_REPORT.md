# Siragu Flex Billing v1.0.1 – Final Release Report

## 1. Repository & Release Links
- **GitHub Repository URL:** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing
- **Published GitHub Release URL:** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing/releases/tag/v1.0.1
- **Windows EXE Download URL:** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing/releases/download/v1.0.1/Siragu-Flex-Billing-1.0.1-Setup.exe (90,682,885 bytes)
- **Windows Blockmap URL:** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing/releases/download/v1.0.1/Siragu-Flex-Billing-1.0.1-Setup.exe.blockmap (94,092 bytes)
- **Windows Updater Metadata URL:** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing/releases/download/v1.0.1/latest.yml (366 bytes)
- **Android APK Download URL (debug-signed for internal distribution):** https://github.com/2navinkishore2-wq/Siragu-Flex-Billing/releases/download/v1.0.1/Siragu-Flex-Billing-v1.0.1.apk (10,742,157 bytes)

## 2. Verification & Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| **Save Bill Invoice Preview** | Implemented & Tested | `NewBill.tsx` saves once via `saveInvoiceData` (`src/lib/billing.ts`) and navigates to `/invoices/:id` (`src/pages/InvoiceDetail.tsx`) with Back, Edit, PDF, JPEG, Share, Print, Payment & Status, Audit Trail, and Quick Actions. Verified in `src/lib/billing.test.ts`. |
| **New Bill Form Reset** | Implemented & Tested | `freshBillValues` and `applyFreshBill` reset customer, dimensions (no leftover `10 × 10`), items, discount, charges, collected amount, notes, and saved invoice ID/signature; `<NewBill key="new" />` and `<NewBill key="edit" />` in `src/App.tsx` isolate new vs edit routes; unsaved changes trigger a discard confirmation. Verified in `src/lib/billing.test.ts`. |
| **Android Google Login** | Fixed in Build (Device Sign-In Pending User Verification) | Added `rgcfaIncludeGoogle = true` in `android/variables.gradle` (so `com.google.android.gms:play-services-auth` is compiled into the APK) and `FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] }` in `capacitor.config.ts`, plus improved error surfacing and native `signOut` in `src/lib/firebase.ts`. Verified `assets/capacitor.config.json` and matching debug signing SHA-1/SHA-256 inside the APK. Interactive login on a physical Android device with Play Services was not run from this headless session. |
| **Windows Google Login** | Configured in Build (Interactive Browser Sign-In Pending User Verification) | `electron/google-oauth.json` is baked into `release\win-unpacked` and `Siragu-Flex-Billing-1.0.1-Setup.exe` by `scripts/build-win.mjs` (main-process PKCE + loopback callback in `electron/main.cjs`). Interactive browser sign-in was not executed in this headless session. |
| **Web Google Login** | Configured | Uses `signInWithPopup` / `signInWithRedirect` in `src/lib/firebase.ts` with `sk-flex-billing` web config. Not interactively tested in a live browser this session. |
| **Outstanding Balance & Accounting** | Implemented & Tested | `calc.ts`, `ledger.ts`, and `AppContext.tsx` derive outstanding balances directly from active invoices and payments. Verified across all 9 regression tests in `src/lib/accounting.test.ts` (Tests A–H + no-negative-balance check). |
| **Customer Cascade Delete** | Implemented & Tested | `deleteCustomer(id, true)` removes the customer, linked invoices, and linked payments atomically; `Customers.tsx` displays a 5-second countdown confirmation modal with billed, paid, outstanding, and post-deletion outstanding totals. |
| **Firebase Sync** | Configured | Uses `apps/siragu-flex/accounts/{uid}/app/main` in `sk-flex-billing` (`src/lib/firebase.ts`). Live Firestore round-trip requires interactive Google sign-in. |
| **PDF, JPEG & Printing** | Implemented | Handled in `src/lib/exporters.ts`, `src/lib/invoiceHtml.ts`, and `src/pages/InvoiceDetail.tsx` (read-only against the saved invoice so repeated clicks never duplicate bills). Hardware printer and file-open checks require interactive desktop/device testing. |
| **Automated Tests** | **33 / 33 Passed** | `vitest run`: `src/lib/accounting.test.ts` (9), `src/lib/calc.test.ts` (17), `src/lib/billing.test.ts` (7). `tsc --noEmit` and `vite build` passed with 0 errors. |
| **Automatic Updates** | Configured & Feed Verified | `electron-builder.yml`, `scripts/build-win.mjs`, `release/win-unpacked/resources/app-update.yml`, and `.env` (`VITE_GITHUB_REPO`) all point to `2navinkishore2-wq/Siragu-Flex-Billing`. `GET /releases/latest` returns HTTP 200 with `v1.0.1`, `latest.yml` SHA-512 matches `Siragu-Flex-Billing-1.0.1-Setup.exe` (`tS33HIkIASrzvzcZ448jgIcWlYQdFEul9p7WaVtMSMVrPG6Cl9IcX+MT1E/6Ct/Jf56uuEcyYOUcaIip1hsvWw==`), and `Restart & Install` is enabled only after `update-downloaded`. Note: any previously installed EXE built with the old placeholder owner requires one manual install of `Siragu-Flex-Billing-1.0.1-Setup.exe`; end-to-end upgrade testing requires publishing a future version (e.g., `v1.0.2`). |

## 3. Android Signing Note
- `Siragu-Flex-Billing-v1.0.1.apk` is **debug-signed** for internal distribution using `C:\Users\skmed\.android\debug.keystore`:
  - **SHA-1:** `5E:E5:4A:6A:F3:F7:0B:E9:85:C9:C8:D9:33:95:C4:EE:A9:1D:45:EE`
  - **SHA-256:** `6B:2C:44:7F:30:0A:C2:80:66:90:E5:E4:60:22:EC:49:B8:71:9B:E3:7D:1F:01:02:26:85:E5:00:8E:CF:FB:97`
