# Icon-library manifest fields

`manifest.json` is the provenance ledger for every asset under `brands/` and `gradients/`.

## Top level

- `library` — the owning package subpath.
- `placement` — where the library lives and how it ships.
- `tiers` — the three icon tiers (official file icons, brand logos, original gradients).
- `trademarkPolicy` — the nominative-use disclosure for brand logos.
- `sources` — a description for each `source` id used by an asset.
- `assets` — one record per committed SVG file.

## Asset record

- `id` — stable asset id (`brands:<name>` / `gradients:<name>`).
- `kind` — `brand` or `gradient`.
- `file` — path relative to the library root.
- `source` — one of the `sources` ids (first-party-connector, simple-icons,
  lobehub-lobe-icons, base-artwork, vendor-png-vectorized, original-gradient, reuse-master).
- `url` — where the source asset was obtained.
- `license` — the license covering the SVG drawing/source (CC0-1.0, MIT, PSF,
  trademark-nominative). Trademark rights remain with the brand owner.
- `brand` — the brand name (brand assets).
- `skills` — the skills that wear this asset as their served `icon.svg`.
- `sha256` / `bytes` — the committed file's hash and size; the focused test verifies both.
- `subject` / `hue` / `accent` — the gradient template and palette (original gradients).
- `reuse` — the master asset reused verbatim (reuse-master gradients).
- `adaptation` / `note` — any recoloring/vectorization disclosure or provenance note.