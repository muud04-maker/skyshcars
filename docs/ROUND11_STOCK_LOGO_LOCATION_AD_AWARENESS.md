# Round 11 — A-series stock numbers, official logo, Foshan visits, and Facebook-ad-aware Sales AI

## Stock number migration (all statuses)
- All **521** vehicles renumbered to **A001–A521**, sorted by vehicle id. Status mix preserved: sold 233, available 266, hidden 12, pending_verification 10. Sold/old vehicles were included and remain in inventory.
- Old codes preserved: 905 alias keys in `vehicle_stock_aliases` (old SKY-/SC-/numeric/V16 codes + digit variants). Confirmed aliases: SKY-MXVOHB12-049G → id 113318 → A503; SC00001 → id 1 → A001 (sold).
- Public/AI lookups updated: `publicVehicleByStockOrUrl` (A### + alias fallback), `extractTerms` in buildFacts (A### codes), `matchVehicles` (A###), alias lookup in findVehicles/unavailableRequested. Future imports use atomic `nextStockNumber()` from stock_number_sequence (seeded to 521) → next A522.
- Migration route: `/api/admin/stock-renumber` (GET preview, POST confirm RENUMBER_ALL_VEHICLES; admin only). Transactional, two-phase update to avoid uniqueness collisions. Commit 19b9480.
- Incident caught and fixed: after migration the old `ensureLast50Vehicles()` seeder re-inserted 50 V16 duplicates (ids 116637–116686) because it identifies seeds by old stock_no. Added an alias-aware guard and a guarded undo; the 50 duplicate rows were deleted. Total returned to 521 and calling the vehicle list again no longer re-seeds. Commit 3e10058.
- Verified: new stock A503 last-price reply works ($8,438 → $8,338). Old alias probe returns the same vehicle A503. New-stock example A508 = 2013 Yamaha R6 $4,188; A486 GTR1400 $2,981; A518 Land Cruiser $5,469; A478 2023 Haval Raptor Hi4 $20,000; A521 SANY SY95C $27,344.

## Official Sky Cars logo / profile watermark
- Copied supplied official logo to `public/skycars-logo-official.png`, square profile to `public/skycars-profile.png` (web 420px at skycars-profile-web.png).
- Favicon/apple icons are now cropped from the official gold-SC logo (src/app/icon.png, apple-icon.png, public/apple-touch-icon.png). Header logo on inner pages + homepage now uses the official logo image instead of text/symbol; old custom skycars-logo.svg removed. metadata openGraph image = profile logo.
- The square profile logo is a small subtle fixed watermark (78px, 14% opacity; 54px mobile) on public pages only (`SiteChrome`), not in admin. CSS .skyProfileWatermark.

## Guangzhou HQ / Foshan office & warehouse visits
- About page now has “Visit our office & warehouse”: company in Guangzhou, China; office and warehouse in Foshan City; customers welcome to visit anytime; message WhatsApp to arrange welcome.
- Contact page added the same location block; footer added “Guangzhou, China · Office & warehouse in Foshan City · Visitors welcome anytime”.
- Added approved knowledge #8 (location & visits) for Sales AI so it can answer where/visit questions using owner-confirmed info; no street address was invented.

## Facebook ad awareness
- Created 5 active featured `ai_ad_campaigns` rows (#3–#7) for the 5 vehicles shown in the Facebook ad: 113323 Yamaha R6 / A508 / $4,188; 101201 GTR1400 / A486 / $2,981; 114783 Land Cruiser / A518 / $5,469; 21743 2023 Haval Raptor Hi4 / A478 / $20,000; 115286 SANY SY95C / A521 / $27,344.
- Added `activeAdVehicleForText()`: when an incoming message mentions a currently featured ad vehicle (model / stock), Sales resolves it as the current vehicle before the which-vehicle branch. Verified live dry-run: “I saw your Facebook ad with the 2013 Yamaha R6…” → correct 2013 R6 details, A508, $4,188; “I came from your Facebook ad — how much is the 2023 Haval Raptor Hi4?” → 2023 Raptor Hi4, $20,000, A478.
- Ad context is supplied to Sales replies via recentActiveAdContext. `facebook_ref` left NULL because the actual Facebook ad reference ID was not available in the UI screenshot; if Meta supplies a click-to-WhatsApp ref, add it to the campaign record to match exact referrals. Five active ad rows confirmed.

## Verification / commits
- Tests 629 pass, 0 fail; TypeScript and build pass.
- Key commits: 19b9480 stock migration; 3e10058 seeder guard + undo; 13f52a0 official logo/location/ad-aware; final docs commit after.
