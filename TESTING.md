# Testing guide

## Automated

```bash
npm run typecheck
npm test
npm run build
```

`src/lib/calc.test.ts` covers the money-critical rules:

- sq.ft = width(ft) × height(ft), inch/cm/mm conversion
- amount = sq.ft × rate × quantity and fixed frame price × quantity
- feet/inches parsing and formatting
- invoice status (unpaid / partial / paid / cancelled) from recorded payments
- advance credit excluded from invoice paid, included in customer credit
- cancelled invoices excluded from customer totals
- hydrate() never creates default rates or frame prices

## Manual regression checklist

Record the actual result for each item. Do not mark an item passed unless it was executed.

### Sign-in
1. Windows: launch the installed app → Google popup → returns signed in; close and reopen → session persists.
2. Android: launch the APK → Google sign-in completes (or record the exact block).
3. Sign out, sign in with a second Google account → first account's data must not be visible.
4. **Preview Siragu Flex** → dashboard shows sample data, no account created, data disappears on exit.
5. Airplane mode on → app opens with local data and shows the offline indicator; reconnect → sync completes.

### Billing maths
6. Flex 10 ft × 10 ft at ₹25, qty 1 → ₹2,500 (enter the rate yourself; there are no defaults).
7. 6 ft × 4 ft at ₹25, qty 2 → ₹1,200.
8. 120 in × 120 in → 100 sq.ft.
9. Frame 4 ft × 3 ft with a ₹450 fixed price, qty 1 → ₹450 (not sq.ft × rate).
10. Product with no rate → bill warns and cannot be saved until a rate is entered.
11. Save the rate to the product → next bill pre-fills it; old invoices keep the original rate.
12. Discount ₹100 and additional charge ₹50 on ₹2,500 → ₹2,450.
13. Advance ₹500 available, use ₹300, collect ₹1,000 on ₹2,500 → balance ₹1,200.
14. Record a partial payment, then a second one → status becomes paid at zero balance.
15. Try to collect more than the balance → refused with clear message.
16. Cancel an invoice that used advance → credit returns to the customer.
17. Edit an invoice → later collections are preserved; billing-time collection is replaced.

### Documents
18. PDF opens, is A4, no cropped rows, logo and Tamil text correct.
19. JPEG opens and is legible at 100%.
20. Print opens the system dialog with the same layout.
21. Android: save to Documents and share sheet both work.
22. Payment QR: off by default; upload → preview; toggle → appears on the invoice; remove → gone.
23. Invoice colours do not change when switching app themes.

### Data
24. Backup export produces a JSON file; import validates and asks for confirmation.
25. Importing a damaged file shows a specific error and changes nothing.
26. Two devices: create a bill on one, it appears on the other within seconds.
27. Offline bill creation syncs after reconnecting without duplicates.

## Platform notes

- Windows sign-in needs the packaged/localhost build; `file://` cannot complete Google OAuth.
- Android release builds must be signed with the same key to keep app data across updates.
- Printer hardware (thermal/Bluetooth/USB) was not available for testing; report status honestly.
