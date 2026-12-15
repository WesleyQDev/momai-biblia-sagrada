# Credits and data provenance

This file records what is in this repository, where the labels in the code
say it comes from, and what still needs verification. It only states facts
evidenced in this repository. Where the repository contains no license,
source URL, or edition record for a dataset, this file says so instead of
guessing.

## Original code

- Extension source code: Copyright (c) 2026 WesleyQDev, MIT License
  (see `LICENSE`). `package.json` lists `"license": "MIT"` and
  `"author": "WesleyQDev"`. The earliest commit in this repository is dated
  2026-09-03.
- The MIT license covers the original code only. It does not cover the
  bundled Bible texts, hymn texts, translation overlays, or heading data
  described below.

## Bible texts

App labels and file names come from `src/services/bible-languages.ts`. The
repository contains no per-file license, source URL, or edition metadata for
these datasets.

| Language | Label in code | File |
| --- | --- | --- |
| pt-BR | Almeida Revista e Atualizada (Almeida) | `almeida.json` |
| en-US | King James Version (KJV) | `kjv.json` |
| es | Reina-Valera 1909 (RV1909) | `rv1909.json` |
| fr | Louis Segond 1910 (LSG) | `lsg.json` |
| de | Lutherbibel 1912 (LU1912) | `luth1912.json` |
| it | Riveduta 1927 (RIV) | `riveduta.json` |

Status, without definitive legal claims:

- KJV, RV1909, LSG 1910, Lutherbibel 1912, and Riveduta 1927 are historic
  translations generally regarded as public domain in many jurisdictions.
  Their public domain status, and the exact editions bundled here, still
  need verification because this repository records no provenance for them.
- Almeida Revista e Atualizada (ARA) is associated with SBB (Sociedade
  Bíblica do Brasil) copyright and trademark. No license or authorization
  for `almeida.json` was found in this repository. Redistribution of this
  dataset is pending verification and must not be assumed permitted.

## Harpa Cristã hymns

### Portuguese base

- File: `assets/harpa/harpa-crista.json` (640 hymns, language `pt-BR`,
  role `base`).
- The previous `source` string claimed this hymnal is public domain
  ("hinário de domínio público"). The repository records no edition,
  provenance, or license file supporting that claim, so it is unverified
  and needs checking. The current `source` string therefore describes the
  dataset without repeating a legal claim.

### Translation overlays

All five overlays are partial legacy machine-assisted translations produced
by an earlier pipeline that called an unofficial Google Translate endpoint.
They were not produced or reviewed as human editorial translations, and no
human translation claim is made for them. The generation script no longer
calls that endpoint and no longer translates anything (see below).

| Overlay file | Language | Translated hymns | Base hymns |
| --- | --- | --- | --- |
| `harpa-en-US.json` | en-US | 640 | 640 |
| `harpa-es.json` | es | 320 | 640 |
| `harpa-fr.json` | fr | 244 | 640 |
| `harpa-de.json` | de | 229 | 640 |
| `harpa-it.json` | it | 2 | 640 |

Each overlay now carries honest metadata: `totalHymns` and
`translatedHymns` equal the number of translated entries actually present,
`baseTotalHymns` is 640, plus `language`, `kind: "translation-overlay"`, a
`source` string that states the partial coverage, and a
`translationMethod` field recording the legacy machine-assisted provenance.
At runtime, hymns missing from an overlay fall
back to the Portuguese original, so a partial overlay never renders blanks.
Translation quality and licensing for publication may require further
review; coverage alone does not settle either question.

`scripts/generate-harpa-translations.mjs` now has a different job than its
name suggests: it validates the base and overlays (structure, numbering,
coverage, and structural match against the base), normalizes the metadata
above, and writes minified JSON. It makes no network calls and never
creates or edits translations. New translations require a licensed or
human-reviewed source.

## Bible section headings

- Shipped files: `assets/bible/headings/pt-BR.json`, `en-US.json`, `es.json`,
  `fr.json`, `de.json`, and `it.json`, 5 headings each.
- Source of truth: `scripts/headings-curated.json`, holding the 5 manually
  curated pericopes (`1-1-1`, `40-2-1`, `40-2-13`, `40-2-16`, `40-2-19`) in
  all 6 languages. The strings are preserved exactly as previously defined
  in the generator's curated overrides, including accents and the curly
  apostrophe in the Italian Matthew heading.
- `scripts/generate-headings.mjs` deterministically reshapes that curated
  file into the per-language assets. It performs no network access, reads
  no ESV data, and applies no regex translation.
- Limitation: heading coverage is intentionally minimal. Previously, bulk
  headings were regex-generated from English ESV headings (`scripts/esv.json`),
  which produced heavily English-leaked, unreliable non-English titles. All
  ESV-derived bulk headings have been deleted, and the ESV source data has
  been removed from this repository. Expanding heading coverage waits for
  reliable licensed localized sources; this project does not invent
  translations to fill the gap.

## Changes made in this cleanup pass

- Removed dead source data from Git (staged deletions, no commit made by
  this pass): `scripts/esv.json`, `scripts/naa_usx/**` (including
  SearchIndex binaries), `scripts/sil_pericopes.csv`, and
  `scripts/test-usx-parser.mjs` (it only read a file under `naa_usx`).
  References were checked first; the only code referencing the removed
  data was the heading generator being rewritten and that USX test script.
  77 files totaling 20,809,498 bytes were removed.
- Pruned `assets/bible/headings/*.json` from 2,390 entries per language to
  the 5 curated pericopes per language, moving the curated strings to
  `scripts/headings-curated.json` and rewriting the generator as described
  above.
- Fixed Harpa overlay metadata so it states actual coverage instead of
  claiming 640 translated hymns everywhere, added provenance fields, and
  minified all 6 Harpa JSON files. No hymn titles, stanzas, or choruses
  were added, removed, or edited.
- Minified `assets/bible/almeida.json` whitespace only (4,329,544 bytes to
  3,995,783 bytes); the parsed Bible content is unchanged.
- Added `LICENSE`, `NOTICE.md`, and this file.
- No Bible text bodies were changed in this pass.

## Items needing verification

- ARA (`almeida.json`): obtain or confirm SBB license/authorization before
  redistributing; none was found in this repository.
- KJV, RV1909, LSG 1910, Lutherbibel 1912, Riveduta 1927: confirm the exact
  bundled editions and their status in the relevant jurisdictions. No
  source URLs are recorded in this repository for these datasets, and none
  are invented here.
- Harpa Cristã base: identify the edition and provenance behind the 640
  hymns and verify the former public domain claim.
- Harpa overlays: review translation quality and publication licensing for
  the legacy machine-assisted translations before presenting them as
  finished translations.
- Headings: expanded pericope coverage requires licensed localized heading
  sources for all 6 languages.
