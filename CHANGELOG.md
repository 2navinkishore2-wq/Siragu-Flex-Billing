# Changelog

## 1.0.3 – Cash in hand, detailed Owner Report, fixed-size prices

Cash now reflects what is actually left after expenses, the day-end report is a
complete owner pack with daily/monthly/yearly/custom periods and CSV/XLSX/PDF
exports, and Flex, Star, Vinyl and Sunpack can each keep a saved fixed-size
price list next to their normal square-foot rate.

### Money
- Dashboard “Cash Received” is now **Cash in Hand / Net Cash**: gross cash
  received, cash expenses and the net left over, with a link that opens Expenses
  filtered to the same day.
- Net cash = cash collections − cash expenses − cash refunds, calculated from
  payment records only. UPI and bank expenses never reduce cash, an expense is
  never deducted twice, and a negative figure is shown as negative.
- Business dates now use Asia/Kolkata everywhere (previously UTC, which shifted
  bills made between 00:00 and 05:30 IST into the previous day).

### Owner Report
- Periods: Daily (today / yesterday / any date), Monthly (any month and year),
  Yearly, and Custom from–to. Both end dates are included and every section and
  export uses the same period.
- Sections A–F: business summary, bill amount details, customer outstanding,
  payment collections, detailed expenses (the owner’s exact expense names) and
  the final cash summary. Product sizes/rates stay off this report.
- Exports: CSV, real formatted .xlsx workbook (five sheets), A4 PDF, Share and
  Print. Named walk-in customers keep the name saved on the bill.

### Fixed-size pricing
- Flex, Star, Vinyl and Sunpack each have their own fixed-size price list in
  Products & Rates (add/edit/delete/search, active flag, duplicate sizes refused).
- New Bill shows a Fixed Size selector above width/height; choosing one fills the
  size, unit and saved price and bills price × quantity. Square feet are never
  multiplied in again, and editing a dimension switches back to sq.ft pricing.
- Each invoice line now records the pricing method and the price used, so later
  preset edits never change an old bill. Frame pricing and normal sq.ft pricing
  are unchanged.

### Fixes
- The sidebar version label was hardcoded to “1.0.1”; it now reads the real build
  version (this is why a 1.0.2 install still showed 1.0.1).
- Cloud sync failures now report an actionable cause (permission-denied rules,
  unauthenticated session, unreachable Firestore, oversized document, quota)
  instead of a bare error string.

## 1.0.2 – Google session now survives app restarts

Fixed the login loop where the Windows EXE asked for Google sign-in on every
launch even though the account was still signed in.

### Fix
- The packaged app is now always served from one fixed loopback origin
  (`http://localhost:47615`) instead of a fresh random port each start. Firebase
  Auth keeps the session in localStorage/IndexedDB, which are scoped per origin,
  so the changing port hid the previous session and forced a new sign-in.
- The Android WebView origin is pinned explicitly (`https://localhost`) for the
  same reason.
- Nothing else changed: same Firebase project, same OAuth clients, same data,
  same UI, same billing logic. Signing in once after installing 1.0.2 is enough;
  from then on the session is restored until Logout or revocation.

## 1.0.1 – UI redesign, unified pricing, Google sign-in

Screens now follow the Kalai Digital layout while keeping the Siragu name, logo,
business details and Blue & White default theme.

### Interface
- Sidebar reorganized into Workspace (Dashboard, New Bill, Bill History, Customers),
  Management (Products & Rates, Payments, Expenses, Reports) and System (Settings),
  with cloud sync, printer status, Google profile photo/name/email and logout at the bottom.
- Dashboard rebuilt: welcome banner with time-based greeting and live clock, eight metric
  cards in a 4 × 2 desktop grid, sales trend chart with Daily/Weekly/Monthly filters,
  six quick actions and recent bills.
- New Bill rebuilt as numbered sections (customer & date, product & calculation, payment)
  with product tabs Flex | Star | Vinyl | Sunpack | Frame | Custom, a sticky summary and
  separate Save, Save & print, Share, Save & new, PDF and JPEG actions.
- Frame billing records the beading choice on the invoice and keeps the fixed size price
  when no separate beading price is configured.
- Products & Rates is now one page: four editable ₹/sq.ft rate cards with availability and
  saved status, the frame availability panel, and the frame price table.
- Backup & Restore and About & Updates moved inside Settings; Outstanding and Customer
  Ledger are reachable from Customers.
- Removed the File/Edit/View/Help menu from the packaged Windows app.
- Fixed horizontal scrolling and hardcoded colours that broke dark themes.
- Three new premium dark themes: Midnight Navy, Obsidian Gold and Forest Night (18 total).

### Data
- Selling rates moved to the category level (`ratePerSqft`) so each product has one rate card.
  Rates already saved on products are reused, never replaced with a default.
- Walk-in billing no longer creates a customer record when name and phone are left empty.
- Frame prices already saved by Siragu users are preserved; the list still starts empty.

### Google sign-in
- Windows: official Google page in the system browser with PKCE and a loopback callback
  handled by the Electron main process, then Firebase credential sign-in.
- Android: native Google account picker through @capacitor-firebase/authentication with the
  Firebase JS SDK kept as the single session source.
- Safe diagnostics on the welcome screen (platform, project, auth domain, origin, missing keys).

### Fixes
- Saving is idempotent: Save, Save & print, Share, Download PDF and Download JPEG can no
  longer write a second copy of the same bill. Re-saving after an edit updates the existing
  invoice, and re-clicking an export reuses the saved bill instead of creating a new one.
- Switching product tabs no longer discards an item that is being edited.
- "Save this rate for the category" now travels with the bill it was entered on.
- Google sign-in uses the shared `sk-flex-billing` project and the
  `apps/siragu-flex/accounts/{uid}` namespace, so SK Flex and Kalai Digital data stay separate.

## 1.0.0 – Siragu Flex Billing

First public release.

### Billing
- Automatic invoice numbers (`SF-0001`), editable prefix and counter.
- Multi-item bills with category, product or custom item, per-item design/party name separate
  from the customer.
- Square feet from width × height with ft, inch, cm and mm input; amount = sq.ft × rate × quantity,
  rounded to two decimals.
- Fixed frame prices from the Frame Price List; never silently uses a sq.ft rate for frames.
- No default rates or frame prices anywhere in the app.
- Discount, labelled additional charges, grand total, advance credit, collected-now, balance.
- Cash / UPI / bank / credit payment methods; partial payments and advance credit.
- Validation that blocks saving without a name, size, quantity or rate.
- Edit, duplicate, cancel/restore and delete safeguards; payments remain the source of money truth.

### Records
- Customers with summaries, bills, payments, ledger and CSV statement.
- Products and rates grouped by the five categories, editable and hideable.
- Frame price list with duplicate name + size + unit protection.
- Expenses with monthly totals and CSV export.
- Dashboard, outstanding and reports (daily sales, product-wise, payment methods, six-month trend).

### Documents
- A4 invoice with the supplied Siragu dove logo, Tamil business name, address, phone, customer
  block, item table, totals, balance, optional QR and signature area.
- Embedded Noto Sans Tamil (400/600/700) so Tamil renders on Windows and Android.
- PDF with row-aware page breaks, high-resolution JPEG, print dialog, mobile share.
- Invoice paper uses fixed colours and never follows the app theme.

### Platform
- Windows Electron app served from a loopback origin so Google sign-in works; NSIS installer, ICO,
  desktop shortcut, electron-updater with `latest.yml`.
- Android Capacitor app with adaptive launcher icons, Documents saving and share sheet.
- 15 themes persisted and synced.
- Google sign-in with clear error messages, session persistence, preview mode with in-memory sample
  data, offline-first local storage, Firestore sync indicator and per-account security rules.
- Validated JSON backup/restore and a guarded data reset.

### Known limitations
- No camera QR scanning, inventory/wastage, or automatic Bluetooth/USB printer pairing.
- Thermal printing depends on the installed printer driver.
- A Firestore account document is limited to 1 MiB; very large histories need archiving.
- The Android build in CI is unsigned (debug); release signing requires your own keystore.
