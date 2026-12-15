#!/usr/bin/env node
/**
 * Validates the Harpa Crista datasets in assets/harpa/ and normalizes
 * their metadata to reflect the actual coverage of each file.
 *
 * This script no longer translates anything. The existing overlays
 * (en-US, es, fr, de, it) are legacy partial translations produced by an
 * earlier pipeline that called an unofficial Google Translate endpoint.
 * They were not editorially reviewed, and their coverage is partial:
 * the runtime falls back to the Portuguese original for every hymn that
 * an overlay does not contain. New translations must come from a licensed
 * or human-reviewed source and be added and reviewed as data changes;
 * they are never generated automatically here. This script makes no
 * network calls.
 *
 * What a default run does:
 *   1. Validates the Portuguese base dataset (harpa-crista.json).
 *   2. Validates each in-scope translation overlay against the base:
 *      hymn numbers, uniqueness and order, stanza and chorus structure,
 *      and that no entry is still identical to the Portuguese original.
 *   3. Rewrites truthful metadata on each in-scope file (actual hymn
 *      counts, base total, language, kind/role, provenance) and writes
 *      minified JSON. Hymn content itself is never edited, translated,
 *      added, or removed by this script.
 *
 * Usage:
 *   node scripts/generate-harpa-translations.mjs                    # validate + rewrite all files
 *   node scripts/generate-harpa-translations.mjs --check            # validate only, no writes, exit non-zero on error
 *   node scripts/generate-harpa-translations.mjs --dry-run          # alias for --check
 *   node scripts/generate-harpa-translations.mjs --lang=es          # one overlay only
 *   node scripts/generate-harpa-translations.mjs --lang=pt-BR       # base dataset only
 *
 * --lang filters which files are validated for metadata and rewritten.
 * The base dataset is always loaded and structurally validated as the
 * reference for overlay checks.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const HARPA_DIR = path.join(__dirname, '..', 'assets', 'harpa')

const BASE_LANGUAGE = 'pt-BR'
const OVERLAY_LANGUAGES = ['en-US', 'es', 'fr', 'de', 'it']
const ALL_LANGUAGES = [BASE_LANGUAGE, ...OVERLAY_LANGUAGES]

const TRANSLATION_METHOD =
  'legacy machine-assisted translation (unofficial Google Translate endpoint), not editorially reviewed'

function fileForLanguage(language) {
  return language === BASE_LANGUAGE ? 'harpa-crista.json' : `harpa-${language}.json`
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJsonMinified(filePath, data) {
  const payload = `${JSON.stringify(data)}\n`
  const byteLength = Buffer.byteLength(payload, 'utf8')
  const tmpPath = `${filePath}.tmp`
  // Windows can briefly hold the target (indexer/AV/editor), so retry the
  // rename and fall back to a direct overwrite when rename keeps failing.
  let lastError = null
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.writeFileSync(tmpPath, payload, 'utf8')
      fs.renameSync(tmpPath, filePath)
      return byteLength
    } catch (err) {
      lastError = err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 * (attempt + 1))
    }
  }
  try {
    fs.writeFileSync(filePath, payload, 'utf8')
    fs.rmSync(tmpPath, { force: true })
    return byteLength
  } catch {
    throw lastError
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function chorusLines(hymn) {
  return Array.isArray(hymn.chorus) && hymn.chorus.length > 0 ? hymn.chorus : null
}

function validateHymnStructure(hymn, label, errors) {
  const where = `${label} hymn ${hymn && hymn.number}`
  if (!hymn || typeof hymn !== 'object' || Array.isArray(hymn)) {
    errors.push(`${label}: hymn entry must be an object`)
    return
  }
  if (!Number.isInteger(hymn.number)) {
    errors.push(`${label}: hymn number ${JSON.stringify(hymn.number)} is not an integer`)
  }
  if (!isNonEmptyString(hymn.title)) {
    errors.push(`${where}: title must be a non-empty string`)
  }
  if (!Array.isArray(hymn.stanzas) || hymn.stanzas.length === 0) {
    errors.push(`${where}: stanzas must be a non-empty array`)
  } else {
    hymn.stanzas.forEach((stanza, stanzaIndex) => {
      if (!Array.isArray(stanza) || stanza.length === 0) {
        errors.push(`${where}: stanza ${stanzaIndex + 1} must be a non-empty array of lines`)
        return
      }
      stanza.forEach((line, lineIndex) => {
        if (!isNonEmptyString(line)) {
          errors.push(`${where}: stanza ${stanzaIndex + 1} line ${lineIndex + 1} must be a non-empty string`)
        }
      })
    })
  }
  if ('chorus' in hymn && hymn.chorus !== undefined) {
    if (!Array.isArray(hymn.chorus)) {
      errors.push(`${where}: chorus must be an array when present`)
    } else {
      hymn.chorus.forEach((line, lineIndex) => {
        if (!isNonEmptyString(line)) {
          errors.push(`${where}: chorus line ${lineIndex + 1} must be a non-empty string`)
        }
      })
    }
  }
}

function validateSequence(hymns, label, errors, { maxNumber, requireContiguousFromOne }) {
  let previous = 0
  for (let i = 0; i < hymns.length; i++) {
    const number = hymns[i]?.number
    if (!Number.isInteger(number)) continue // already reported by structure validation
    if (requireContiguousFromOne && number !== i + 1) {
      errors.push(`${label}: hymn at position ${i + 1} has number ${number}, expected ${i + 1} (base numbers must be sorted and contiguous from 1)`)
      return
    }
    if (number <= previous) {
      errors.push(`${label}: hymn numbers must be unique and sorted ascending (position ${i + 1} has ${number} after ${previous})`)
      return
    }
    if (maxNumber !== undefined && (number < 1 || number > maxNumber)) {
      errors.push(`${label}: hymn number ${number} is outside the valid range 1..${maxNumber}`)
      return
    }
    previous = number
  }
}

function validateOverlayAgainstBase(hymn, original, label, errors) {
  const where = `${label} hymn ${hymn.number}`
  if (!original) {
    errors.push(`${where}: no matching hymn in the base dataset`)
    return
  }
  if (!Array.isArray(hymn.stanzas) || !Array.isArray(original.stanzas)) return // already reported
  if (hymn.stanzas.length !== original.stanzas.length) {
    errors.push(`${where}: stanza count ${hymn.stanzas.length} does not match base (${original.stanzas.length})`)
  } else {
    for (let i = 0; i < original.stanzas.length; i++) {
      const got = hymn.stanzas[i]
      if (!Array.isArray(got) || got.length !== original.stanzas[i].length) {
        errors.push(`${where}: stanza ${i + 1} line count ${Array.isArray(got) ? got.length : 'n/a'} does not match base (${original.stanzas[i].length})`)
      }
    }
  }
  const originalChorus = chorusLines(original)
  const translatedChorus = chorusLines(hymn)
  if ((originalChorus === null) !== (translatedChorus === null)) {
    errors.push(`${where}: chorus presence does not match base (base ${originalChorus ? 'has' : 'has no'} chorus, overlay ${translatedChorus ? 'has' : 'has no'} chorus)`)
  } else if (originalChorus && translatedChorus.length !== originalChorus.length) {
    errors.push(`${where}: chorus line count ${translatedChorus.length} does not match base (${originalChorus.length})`)
  }
  const translatedText = JSON.stringify({ title: hymn.title, stanzas: hymn.stanzas, chorus: translatedChorus })
  const originalText = JSON.stringify({ title: original.title, stanzas: original.stanzas, chorus: originalChorus })
  if (translatedText === originalText) {
    errors.push(`${where}: entry is identical to the Portuguese base (untranslated)`)
  }
}

function expectedBaseMetadata(hymnCount) {
  return {
    source: `Harpa Cristã: ${hymnCount} hymns (Portuguese original, base dataset)`,
    totalHymns: hymnCount,
    language: BASE_LANGUAGE,
    role: 'base'
  }
}

function expectedOverlayMetadata(language, hymnCount, baseTotalHymns) {
  return {
    source: `Harpa Cristã translation overlay (${language}): ${hymnCount} of ${baseTotalHymns} hymns, Portuguese fallback for missing hymns`,
    totalHymns: hymnCount,
    translatedHymns: hymnCount,
    baseTotalHymns,
    language,
    kind: 'translation-overlay',
    translationMethod: TRANSLATION_METHOD
  }
}

function collectMetadataErrors(dataset, expected, label) {
  const errors = []
  for (const [key, value] of Object.entries(expected)) {
    if (dataset[key] !== value) {
      errors.push(`${label}: metadata "${key}" is ${JSON.stringify(dataset[key])}, expected ${JSON.stringify(value)}`)
    }
  }
  for (const key of Object.keys(dataset)) {
    if (key !== 'hymns' && !(key in expected)) {
      errors.push(`${label}: unexpected metadata field "${key}"`)
    }
  }
  return errors
}

function loadDataset(language, structuralErrors) {
  const filePath = path.join(HARPA_DIR, fileForLanguage(language))
  let dataset
  try {
    dataset = readJson(filePath)
  } catch (err) {
    structuralErrors.push(`${filePath}: cannot read or parse JSON (${err.message})`)
    return { language, filePath, dataset: null, hymns: [] }
  }
  if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)) {
    structuralErrors.push(`${filePath}: top level must be a JSON object`)
    return { language, filePath, dataset: null, hymns: [] }
  }
  if (!Array.isArray(dataset.hymns)) {
    structuralErrors.push(`${filePath}: "hymns" must be an array`)
    return { language, filePath, dataset, hymns: [] }
  }
  return { language, filePath, dataset, hymns: dataset.hymns }
}

function main() {
  const args = process.argv.slice(2)
  const checkOnly = args.includes('--check') || args.includes('--dry-run')
  let requested = null
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--check' || arg === '--dry-run') continue
    if (arg.startsWith('--lang=')) {
      requested = arg.slice('--lang='.length)
    } else if (arg === '--lang' && i + 1 < args.length) {
      requested = args[++i]
    } else {
      console.error(`Unknown or incomplete argument: ${arg}`)
      console.error('Usage: node scripts/generate-harpa-translations.mjs [--check|--dry-run] [--lang=<language>]')
      process.exit(1)
    }
  }
  if (requested !== null && requested === '') requested = null
  if (requested && !ALL_LANGUAGES.includes(requested)) {
    console.error(`Unknown language: ${requested}. Use one of: ${ALL_LANGUAGES.join(', ')}`)
    process.exit(1)
  }

  const inScope = requested ? [requested] : ALL_LANGUAGES
  const structuralErrors = []
  const metadataErrors = []

  // The base dataset is always the structural reference for overlays.
  const baseLoaded = loadDataset(BASE_LANGUAGE, structuralErrors)
  const baseHymns = baseLoaded.hymns
  const baseTotalHymns = baseHymns.length

  for (const hymn of baseHymns) validateHymnStructure(hymn, `${BASE_LANGUAGE} (base)`, structuralErrors)
  validateSequence(baseHymns, `${BASE_LANGUAGE} (base)`, structuralErrors, {
    requireContiguousFromOne: true
  })

  if (baseLoaded.dataset && inScope.includes(BASE_LANGUAGE)) {
    metadataErrors.push(...collectMetadataErrors(baseLoaded.dataset, expectedBaseMetadata(baseTotalHymns), BASE_LANGUAGE))
  }

  const baseByNumber = new Map()
  for (const hymn of baseHymns) {
    if (Number.isInteger(hymn?.number)) baseByNumber.set(hymn.number, hymn)
  }

  console.log(`[${BASE_LANGUAGE}] base hymns: ${baseTotalHymns}`)

  const overlays = []
  for (const language of OVERLAY_LANGUAGES) {
    if (!inScope.includes(language)) continue
    const loaded = loadDataset(language, structuralErrors)
    const { hymns } = loaded
    for (const hymn of hymns) validateHymnStructure(hymn, language, structuralErrors)
    validateSequence(hymns, language, structuralErrors, {
      maxNumber: baseTotalHymns,
      requireContiguousFromOne: false
    })
    for (const hymn of hymns) {
      if (Number.isInteger(hymn?.number)) {
        validateOverlayAgainstBase(hymn, baseByNumber.get(hymn.number), language, structuralErrors)
      }
    }
    if (loaded.dataset) {
      metadataErrors.push(
        ...collectMetadataErrors(loaded.dataset, expectedOverlayMetadata(language, hymns.length, baseTotalHymns), language)
      )
    }
    overlays.push(loaded)
    console.log(`[${language}] overlay hymns: ${hymns.length} of ${baseTotalHymns} base hymns`)
  }

  if (structuralErrors.length > 0) {
    for (const error of structuralErrors) console.error(`error: ${error}`)
    console.error(`validation failed with ${structuralErrors.length} structural error(s); no files were written`)
    process.exit(1)
  }

  if (checkOnly) {
    if (metadataErrors.length > 0) {
      for (const error of metadataErrors) console.error(`error: ${error}`)
      console.error(
        `validation failed: metadata does not match actual coverage for ${inScope.join(', ')} (run without --check to normalize metadata and minify)`
      )
      process.exit(1)
    }
    console.log(`check passed: base ${baseTotalHymns} hymns, metadata matches actual coverage for ${inScope.join(', ')}`)
    return
  }

  for (const error of metadataErrors) console.log(`normalizing metadata: ${error}`)

  const targets = []
  if (inScope.includes(BASE_LANGUAGE)) targets.push({ ...baseLoaded, expected: expectedBaseMetadata(baseTotalHymns) })
  for (const loaded of overlays) {
    targets.push({ ...loaded, expected: expectedOverlayMetadata(loaded.language, loaded.hymns.length, baseTotalHymns) })
  }

  for (const target of targets) {
    const normalized = { ...target.expected, hymns: target.hymns }
    const bytes = writeJsonMinified(target.filePath, normalized)
    console.log(`wrote ${target.filePath} (${target.hymns.length} hymns, ${bytes} bytes, minified)`)
  }
  console.log('done: metadata normalized and JSON minified (hymn content unchanged)')
}

try {
  main()
} catch (err) {
  console.error(err)
  process.exit(1)
}
