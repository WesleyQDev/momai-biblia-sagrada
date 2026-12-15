import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES = ['pt-BR', 'en-US', 'es', 'fr', 'de', 'it'] as const

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8')) as Record<
    string,
    unknown
  >
}

function flatten(value: unknown, prefix = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out)
    }
    return out
  }
  out.set(prefix, value)
  return out
}

function placeholders(value: unknown): string {
  const matches = String(value).match(/\{[^}]+\}/g) ?? []
  return [...matches].sort().join(',')
}

const manifest = readJson('manifest.json')
const manifestLocales = manifest.locales as Record<string, Record<string, unknown>>
const dictionaries = Object.fromEntries(
  LOCALES.map((locale) => [locale, flatten(readJson(path.join('locales', `${locale}.json`)))])
)

// Phrases from the old LLM-oriented descriptions ("use when the user asks
// for a verse...") that must never ship in user-facing locale copy again.
const LLM_INSTRUCTION_FRAGMENTS = [
  'use quando',
  'use when the user',
  'úselo cuando',
  'à utiliser lorsque',
  'da utilizzare quando',
  'verwenden, wenn der benutzer',
  'pedir versículo',
  'asks for a verse'
]

describe('locale parity and manifest alignment', () => {
  it('aligns name, description and category with manifest.locales for every locale', () => {
    for (const locale of LOCALES) {
      const dict = readJson(path.join('locales', `${locale}.json`))
      const expected = manifestLocales[locale]
      expect(expected, `manifest.locales.${locale}`).toBeTruthy()
      expect(dict.name, `${locale}.name`).toBe(expected.name)
      expect(dict.description, `${locale}.description`).toBe(expected.description)
      expect(dict.category, `${locale}.category`).toBe(expected.category)
    }
  })

  it('ships no LLM usage instructions in locale descriptions', () => {
    for (const locale of LOCALES) {
      const description = String(readJson(path.join('locales', `${locale}.json`)).description).toLowerCase()
      for (const fragment of LLM_INSTRUCTION_FRAGMENTS) {
        expect(description, `${locale} description contains "${fragment}"`).not.toContain(fragment)
      }
    }
  })

  it('keeps exactly the same keys in all 6 locales', () => {
    const reference = [...dictionaries['pt-BR'].keys()].sort()
    expect(reference.length).toBeGreaterThan(200)
    for (const locale of LOCALES) {
      expect([...dictionaries[locale].keys()].sort(), locale).toEqual(reference)
    }
  })

  it('keeps the same {placeholder} sets per key across locales', () => {
    for (const key of dictionaries['pt-BR'].keys()) {
      const expected = placeholders(dictionaries['pt-BR'].get(key))
      for (const locale of LOCALES) {
        expect(placeholders(dictionaries[locale].get(key)), `${locale} ${key}`).toBe(expected)
      }
    }
  })

  it('has no empty translated strings', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of dictionaries[locale]) {
        expect(typeof value, `${locale} ${key} should be a string`).toBe('string')
        expect(String(value).trim(), `${locale} ${key} is empty`).not.toBe('')
      }
    }
  })

  it('defines copy success and copy error messages for reading and harpa', () => {
    for (const locale of LOCALES) {
      for (const key of ['reading.copied', 'reading.copy_error', 'harpa.copied', 'harpa.copy_error']) {
        const value = dictionaries[locale].get(key)
        expect(typeof value, `${locale} ${key}`).toBe('string')
        expect(String(value).trim(), `${locale} ${key}`).not.toBe('')
      }
    }
  })
})
