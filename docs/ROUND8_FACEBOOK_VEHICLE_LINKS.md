# Round 8 — Sky Cars vehicle link on every Facebook post

- Latest instruction restores the website link: every Facebook vehicle caption must let a buyer click through to the vehicle page for full information.
- `organicFacebookCaption` now inserts **`View full details and photos: https://skyshcars.com/vehicles/{vehicle.id}`** between the Price line and the hashtags. Hashtags (5–7 Africa-focused) remain. No wa.me link is added; the native WhatsApp CTA remains composer-only.
- Backfilled all **14 recent vehicle Facebook posts** with their own vehicle URL (114985 Ford Explorer, 114732 Honda Fit, 114783 Range Rover Vogue, 114381 Haval Dargo, then 113318/113319/113578/113320/113321/113322/113323/113474/113476/101201). Verified every linked vehicle page returns HTTP 200 (14/14) and the Price → link → hashtags order is correct.
- Code commit **8d711b9**; tests 624 pass, build pass; final docs commit after it. Health connected.
