#!/usr/bin/env node
/**
 * Generates the per-language Bible section heading files in
 * assets/bible/headings/ from the manually curated source of truth in
 * scripts/headings-curated.json.
 *
 * Scope limitation: only the 5 curated pericopes in headings-curated.json
 * are shipped (1-1-1, 40-2-1, 40-2-13, 40-2-16, 40-2-19), in each of the
 * 6 languages (pt-BR, en-US, es, fr, de, it). Verse-level heading coverage
 * is intentionally minimal until reliable, licensed localized heading
 * sources exist for all languages.
 *
 * The previous bulk headings were produced by regex-translating English
 * ESV headings. The non-English results were heavily English-leaked and
 * unreliable (for example, mixed-language Portuguese titles), and the
 * ESV-derived source data has been removed from this repository. Those
 * regex-generated entries are deliberately not regenerated here: this
 * script performs no network access, reads no ESV data, and applies no
 * regex translation. It only validates and reshapes the curated data.
 *
 * Key format: `${bookId}-${chapter}-${verse}` (e.g. "40-2-1" for
 * Matthew 2:1). Book IDs are 1 to 66.
 *
 * Usage:
 *   node scripts/generate-headings.mjs           # regenerate all files
 *   node scripts/generate-headings.mjs --check   # validate only, no writes
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CURATED_PATH = path.join(__dirname, 'headings-curated.json')
const HEADINGS_DIR = path.join(__dirname, '..', 'assets', 'bible', 'headings')

const LANGUAGES = ['pt-BR', 'en-US', 'es', 'fr', 'de', 'it']
const KEY_PATTERN = /^(\d{1,2})-(\d{1,3})-(\d{1,3})$/

function fail(errors) {
  for (const error of errors) console.error(`error: ${error}`)
  process.exit(1)
}

function parseKey(key) {
  const match = KEY_PATTERN.exec(key)
  if (!match) return null
  const book = Number(match[1])
  const chapter = Number(match[2])
  const verse = Number(match[3])
  if (book < 1 || book > 66 || chapter < 1 || verse < 1) return null
  return [book, chapter, verse]
}

function compareKeys(a, b) {
  const pa = parseKey(a)
  const pb = parseKey(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

function main() {
  const args = process.argv.slice(2)
  const checkOnly = args.includes('--check')
  const unknown = args.filter((arg) => arg !== '--check')
  if (unknown.length > 0) {
    console.error(`Unknown argument(s): ${unknown.join(', ')}`)
    console.error('Usage: node scripts/generate-headings.mjs [--check]')
    process.exit(1)
  }

  let curated
  try {
    curated = JSON.parse(fs.readFileSync(CURATED_PATH, 'utf8'))
  } catch (err) {
    fail([`cannot read ${CURATED_PATH}: ${err.message}`])
  }

  const errors = []
  if (!curated || typeof curated !== 'object' || Array.isArray(curated)) {
    fail(['headings-curated.json must be a JSON object keyed by heading key'])
  }

  const keys = Object.keys(curated).sort(compareKeys)
  if (keys.length === 0) {
    errors.push('headings-curated.json contains no entries')
  }

  for (const key of keys) {
    if (!parseKey(key)) {
      errors.push(`invalid heading key "${key}": expected <book 1-66>-<chapter >= 1>-<verse >= 1>`)
      continue
    }
    const entry = curated[key]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`"${key}": entry must be an object keyed by language`)
      continue
    }
    for (const language of LANGUAGES) {
      if (!(language in entry)) {
        errors.push(`"${key}": missing required language "${language}"`)
      } else if (typeof entry[language] !== 'string' || entry[language].trim() === '') {
        errors.push(`"${key}": heading for "${language}" must be a non-empty string`)
      }
    }
    for (const language of Object.keys(entry)) {
      if (!LANGUAGES.includes(language)) {
        errors.push(`"${key}": unsupported language "${language}" (expected exactly: ${LANGUAGES.join(', ')})`)
      }
    }
  }

  if (errors.length > 0) fail(errors)

  const datasets = new Map(LANGUAGES.map((language) => [language, {}]))
  for (const key of keys) {
    for (const language of LANGUAGES) {
      datasets.get(language)[key] = curated[key][language]
    }
  }

  for (const language of LANGUAGES) {
    const filePath = path.join(HEADINGS_DIR, `${language}.json`)
    const payload = `${JSON.stringify(datasets.get(language))}\n`
    if (checkOnly) {
      let existing = null
      try {
        existing = fs.readFileSync(filePath, 'utf8')
      } catch {
        errors.push(`${filePath}: missing heading file`)
        continue
      }
      if (existing.replace(/\r\n/g, '\n') !== payload) {
        errors.push(`${filePath}: would be rewritten by this script (run without --check to regenerate)`)
      }
    } else {
      fs.mkdirSync(HEADINGS_DIR, { recursive: true })
      fs.writeFileSync(filePath, payload, 'utf8')
      console.log(`wrote ${filePath} (${keys.length} headings)`)
    }
  }

  if (errors.length > 0) fail(errors)
  console.log(
    checkOnly
      ? `check passed: ${keys.length} curated headings in each of ${LANGUAGES.length} languages`
      : `generated ${keys.length} headings for each of ${LANGUAGES.length} languages`
  )
}

main()
