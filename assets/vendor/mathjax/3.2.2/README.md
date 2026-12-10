# MathJax 3.2.2 (vendored)

Self-hosted subset of [MathJax](https://www.mathjax.org/) 3.2.2 (Apache License 2.0, see `LICENSE`), copied unmodified from the npm package `mathjax@3.2.2`, directory `es5/`:

- `tex-chtml.js` — TeX input, CommonHTML output
- `ui/safe.js` — safe-mode extension (used by the app for generated TeX)
- `output/chtml/fonts/woff-v2/` — fonts

Used by `/assets/site.js` and `/app/app.js`, with the jsDelivr CDN as fallback. To update: `npm pack mathjax@<version>` and copy the same files into a new versioned directory.
