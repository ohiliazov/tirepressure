# Tire pressure calculator

Bike tire pressure calculator (breakpoint-pressure model) as a static web page.
Live at <https://tirepressure.ohiliazov.com>.

The model lives in [`src/tirePressureCalculator.ts`](src/tirePressureCalculator.ts)
(originally [this gist](https://gist.github.com/ohiliazov/78ab70f87c490bf6139635049f78e0c4));
[`src/main.ts`](src/main.ts) is the UI around it.

```bash
npm install
npm run dev     # local dev server
npm test        # vitest
npm run build   # static site in dist/
```

Every push to `main` is tested, built and deployed to GitHub Pages by
`.github/workflows/deploy.yml`. The custom domain comes from `public/CNAME`.
