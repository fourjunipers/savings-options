# Savings (iPhone web app)
Plain static site: no build step, no backend, no accounts, no Docker.
- `index.html` layout and styles, `app.js` all logic, `sw.js` offline support, plus manifest and icons.
- The user's figures live only in localStorage on the phone (key `savings-app-v1`). Never rename that key or change its shape without converting old data, and never commit real figures or backup files: the repo is public.
- Live prices: each has a primary and a backup source, listed in `SOURCES` in `app.js`. All need no key.
- Hosted on GitHub Pages from the main branch root. Do not use Netlify.
