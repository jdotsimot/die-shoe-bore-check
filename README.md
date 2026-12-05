# Die Shoe Bore Check

Checks that the guide bores on an upper and lower die shoe line up, from the
X and Y readings the machinist takes off the control in the top and bottom
setups. Every number in this repo is made up.

- Readings are typed as the control shows them, from X0 Y0 at the center of
  the shoe. The sheet's order: lower top 1 front left, 2 back left, 3 back
  right, 4 front right; upper top and lower bottom 1 front right, 2 back right,
  3 back left, 4 front left; upper bottom 1 front left, 2 back left, 3 back
  right, 4 front right.
- The upper shoe goes in flipped, so its readings are mirrored before the
  compare. The app tries every way a shoe can lie on the table and every order
  the bores could be typed in, and pairs them by the offset bore. A machinist
  who measured in another order or the other way round still gets the right
  pairs, with a note saying what was re-paired.
- With no offset bore (a symmetric pattern) it pairs in the order typed and
  says so. Readings that don't line up any way round (a missing minus sign, a
  typo) are flagged, as is a reading typed twice.
- For each pair it shows dX, dY, the offset between the two centers and the
  true position (2 x the offset, the GD&T number). A toggle picks which one
  the tolerance (default .003937, 0.1 mm) is checked against; it opens on
  true position.

## Layout

- `src/bore.js` does the pairing and the math.
- `web/template.html` is the page; `web/build.mjs` inlines the engine into
  `dist/index.html`.
- `tests/bore.test.js` covers the sheet order, the true position math, every
  orientation, 5,000 random shoes typed in random orders, and bad input.

## Run

```
npm test
npm run build
```

Pushing to `main` runs the tests, builds the page and deploys it to the
`gh-pages` branch for GitHub Pages.
