# Notice

## Code license

The original source code of this extension is licensed under the MIT License
(see `LICENSE`). `package.json` lists the license as MIT and the author as
WesleyQDev. The earliest commit in this repository is dated 2026-09-03, so
the copyright notice in `LICENSE` reads "Copyright (c) 2026 WesleyQDev".

## Third-party data is excluded from the MIT grant

The MIT license above does **not** cover bundled third-party texts or data.
The repository contains no per-file license, source, or edition metadata for
the datasets below, and this notice does not invent any. Rights and
redistribution status for each item must be verified before publication or
further distribution. Details and open items are in `CREDITS.md`.

Bundled Bible datasets (labels and file names from
`src/services/bible-languages.ts`):

- Almeida Revista e Atualizada, `almeida.json` (pt-BR, "Almeida")
- King James Version, `kjv.json` (en-US, "KJV")
- Reina-Valera 1909, `rv1909.json` (es, "RV1909")
- Louis Segond 1910, `lsg.json` (fr, "LSG")
- Lutherbibel 1912, `luth1912.json` (de, "LU1912")
- Riveduta 1927, `riveduta.json` (it, "RIV")

Bundled hymn datasets (`assets/harpa/`):

- `harpa-crista.json`: Portuguese base dataset, 640 hymns. The previous
  `source` string claimed this hymnal is public domain, but the repository
  records no edition, provenance, or license file for it. That claim is
  unverified and needs checking.
- Translation overlays (`harpa-en-US.json`, `harpa-es.json`, `harpa-fr.json`,
  `harpa-de.json`, `harpa-it.json`): partial legacy machine-assisted
  translations produced through an unofficial Google Translate endpoint, with
  no editorial review. Actual coverage is en-US 640, es 320, fr 244, de 229,
  and it 2 hymns of the 640-hymn base; the runtime falls back to Portuguese
  for hymns an overlay does not contain. Their metadata now states this
  coverage and provenance instead of claiming a complete 640-hymn
  translation. Translation quality and licensing for publication may require
  review.

Bundled section headings (`assets/bible/headings/`): only 5 manually curated
pericopes per language are shipped (see `CREDITS.md`).

## What this notice does not do

- It does not grant any rights in the Bible texts, hymn texts, or overlays
  listed above.
- It does not claim that all bundled texts are under MIT, or that all of them
  are public domain. Historic translations such as KJV, RV1909, LSG 1910,
  Luther 1912, and Riveduta 1927 are generally regarded as public domain in
  many jurisdictions, but the exact editions bundled here carry no recorded
  provenance in this repository and must be verified.
- For Almeida Revista e Atualizada (ARA), no license or authorization from
  SBB (Sociedade Bíblica do Brasil) was found in this repository. ARA is
  associated with SBB copyright and trademark claims. Redistribution of
  `almeida.json` is pending verification and must not be assumed permitted.
