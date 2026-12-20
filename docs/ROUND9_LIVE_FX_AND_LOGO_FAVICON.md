# Round 9 — live Africa/Middle East FX on the website and in Sales AI + Sky Cars logo favicon

## Exchange-rate system
- Free USD reference feed: https://open.er-api.com/v6/latest/USD (ExchangeRate-API open access), 51 supported currencies: 36 Africa + 14 Middle East + USD base. Covers NGN, GHS, KES, TZS, UGX, ZAR, ETB, EGP, MAD, XOF, XAF, AED, SAR, QAR, KWD, BHD, OMR, JOD, ILS, TRY and more.
- `src/lib/fx-rates.ts` caches the feed in MySQL table `fx_rates` for 6 h, stores provider as-of time and marks stale cache if the feed fails. It never lets a fetch outage take down prices.
- Public endpoint: `/api/fx/rates` (no-store). Rates page: https://skyshcars.com/exchange-rates (linked in footer) shows all USD-based rates, update time and disclaimer.
- Website: header `Currency` selector (on homepage and other pages) saves choice in browser. Vehicle cards, homepage cards, vehicle detail price, comparisons and saved lists show approximate local-currency amount plus ≈ USD. Default USD; USD is always authoritative.
- Sales AI: live FX context injected into every Sales AI prompt; currency questions bypass the vehicle-clarification branch so they reach the FX-aware reply. Verified dry-run answers: “$3,500 ≈ ₦4,866,820 and AED 12,845” for “$3,500 car in Nigerian naira and UAE dirhams”; direct rate question gave “1 USD ≈ ₦1,390”. Replies state approximately / daily reference / not a payment guarantee.
- Rates are daily-updated reference rates, not a live interbank execution rate. A paid FX data feed would be required for second-by-second rates. USD prices remain authoritative.
- Commits: b3fcd0f (FX system), 97c63a5 (homepage selector + FX instruction), cac58c6 (currency question routing), c3fd92a (logo favicon). Tests: 626 pass; build pass.

## Website favicon — Sky Cars logo
- Replaced earlier admin-car icon favicon with the actual Sky Cars gold SC logo mark (orange gradient from `--sc-gold` → gold, SC + SKY CARS). Source: public/skycars-logo.svg; rendered with sharp to src/app/icon.png 64×64, src/app/apple-icon.png 180×180, public/apple-touch-icon.png 180×180.
- Live homepage icon tag now `/icon.png?dadee9401c52d568` and serves the new PNG.
