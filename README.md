# Christmas Eve Tree Hunt 🎄

Family game for Christmas Eve 2026: find the 100 hidden trees, log them with your personal QR code, complete your secret challenge, share photos.

- `index.html?t=…` — player page (from the QR code in each letter)
- `tv.html` — live leaderboard + photo slideshow for the projector
- `admin.html` — host controls

Static site on GitHub Pages, data in Supabase (`xmas_*` tables, `xmas-photos` bucket). Photos are compressed on the phone before upload.
