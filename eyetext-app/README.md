# Eye Text, at eyetext.app

A Cloudflare Pages project of its own, built from this folder and separate from the main site.

- Root directory: `eyetext-app`
- Build command: none
- Build output directory: `public`
- D1 binding `EYETEXT_DB` (the `eyetext` database), and a secret `EYETEXT_KEY` for `/stats/`

`public/` is the game, `functions/api/` records plays. A push to `main` deploys it.
