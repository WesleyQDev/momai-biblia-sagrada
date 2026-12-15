import { build, context } from 'esbuild'
import { readFileSync, mkdirSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname)
const distDir = path.join(rootDir, 'dist')
const assetsDir = path.join(rootDir, 'assets')
const isProduction = process.env.NODE_ENV === 'production'
// Sourcemaps: kept for normal (debug) builds, disabled for production builds.
const manifest = JSON.parse(readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'))

function fail(message) {
  throw new Error(`[momai-biblia-sagrada:build] ${message}`)
}

function isInsideDir(child, dir) {
  const rel = path.relative(path.resolve(dir), path.resolve(child))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

function cleanDist() {
  const resolvedDist = path.resolve(distDir)
  if (path.basename(resolvedDist) !== 'dist' || !isInsideDir(resolvedDist, rootDir) || resolvedDist === rootDir) {
    fail(`Refusing to clean dist outside the extension root: ${resolvedDist}`)
  }
  rmSync(resolvedDist, { recursive: true, force: true })
  mkdirSync(resolvedDist, { recursive: true })
}

// ui.page and widget entries must be flat dist/<name>.js files: the asset URL
// plugin below resolves assets as ../assets/... from import.meta.url, which
// is only correct while bundles stay directly in dist/.
function parseDistJsEntry(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    fail(`${field} must declare a "dist/<name>.js" entry, got ${JSON.stringify(value)}`)
  }
  const normalized = value.replace(/\\/g, '/')
  const out = normalized.startsWith('dist/') && normalized.endsWith('.js') ? normalized.slice(5, -3) : ''
  if (!out || !/^[A-Za-z0-9._-]+$/.test(out) || out === '.' || out === '..') {
    fail(`${field} must be a flat "dist/<name>.js" path inside dist/, got "${value}"`)
  }
  return out
}

function firstExistingFile(candidates) {
  for (const candidate of candidates) {
    const resolved = path.resolve(rootDir, candidate)
    if (!isInsideDir(resolved, rootDir)) fail(`Source candidate escapes the extension root: ${candidate}`)
    if (existsSync(resolved) && statSync(resolved).isFile()) return candidate
  }
  return null
}

function validateManifestAssetFields() {
  const imageExt = /\.(png|jpe?g|svg|webp|gif|ico)$/i
  for (const field of ['icon', 'icon_bg', 'app_icon']) {
    const value = manifest[field]
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed || trimmed.startsWith('<') || trimmed.startsWith('#') || trimmed.startsWith('//')) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) continue // http:, data:, etc.
    const looksLocal = trimmed.includes('/') || trimmed.includes('\\') || imageExt.test(trimmed)
    if (!looksLocal) continue // bare color/name values are not local files
    const resolved = path.resolve(rootDir, trimmed)
    if (!isInsideDir(resolved, rootDir) || resolved === rootDir) {
      fail(`manifest.${field} "${value}" must stay inside the extension root`)
    }
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      fail(`manifest.${field} declares local asset "${value}" but the file does not exist: ${resolved}`)
    }
  }
}

function validateBackgroundScript() {
  if (!manifest.backgroundScript) return
  const normalized = String(manifest.backgroundScript).replace(/\\/g, '/')
  if (normalized !== 'dist/runtime.js') {
    fail(`manifest.backgroundScript must be "dist/runtime.js" (the only worker bundle this build produces), got "${manifest.backgroundScript}"`)
  }
  if (!existsSync(path.join(rootDir, 'runtime.ts'))) {
    fail('manifest.backgroundScript declares "dist/runtime.js" but runtime.ts is missing at the extension root')
  }
}

const entries = []
function pushEntry(input, out, field) {
  if (entries.some((entry) => entry.out === out)) fail(`${field} duplicates output "dist/${out}.js"`)
  entries.push({ in: input, out })
}

if (manifest.ui?.page) {
  const out = parseDistJsEntry(manifest.ui.page, 'manifest.ui.page')
  const candidates = ['tsx', 'ts', 'jsx', 'js'].map((ext) => `src/${out}.${ext}`)
  const input = firstExistingFile(candidates)
  if (!input) {
    fail(`manifest.ui.page declares "${manifest.ui.page}" but no source entry was found (tried: ${candidates.join(', ')})`)
  }
  pushEntry(input, out, 'manifest.ui.page')
}

if (manifest.ui?.widgets !== undefined && !Array.isArray(manifest.ui.widgets)) {
  fail('manifest.ui.widgets must be an array when present')
}
if (Array.isArray(manifest.ui?.widgets)) {
  manifest.ui.widgets.forEach((widget, index) => {
    const field = `manifest.ui.widgets[${index}]`
    const entry = widget?.entry || widget?.file
    if (!entry) fail(`${field} must declare an "entry" such as "dist/widget-<id>.js"`)
    const out = parseDistJsEntry(entry, `${field}.entry`)
    const id = widget?.id
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) {
      fail(`${field}.id must be a safe identifier used to locate the widget source, got ${JSON.stringify(id)}`)
    }
    const candidates = [
      `src/widgets/${id}.tsx`,
      `src/widgets/${id}.ts`,
      `src/widgets/${id}.jsx`,
      `src/widgets/${id}.js`,
      `src/widget-${id}.tsx`,
      `src/widget-${id}.ts`,
      `src/widget-${id}.jsx`,
      `src/widget-${id}.js`
    ]
    const input = firstExistingFile(candidates)
    if (!input) {
      fail(`${field} declares "${entry}" but no source entry was found for widget "${id}" (tried: ${candidates.join(', ')})`)
    }
    pushEntry(input, out, field)
  })
}

validateManifestAssetFields()
validateBackgroundScript()

// --- MomAI renderer aliases ---------------------------------------------------
// The momai:* aliases in the UI build point into the MomAI renderer source.
// Set MOMAI_REPO_DIR to the MomAI repo root (or its apps/momai folder) to
// override discovery. Only aliases actually imported by UI sources are
// required to exist; unused aliases are kept for compatibility but never
// resolved by esbuild.
const ALIAS_TARGETS = {
  'momai:registry': 'components/chat/SkillResponseRegistry.ts',
  'momai:events': 'hooks/useExtensionEvents.ts',
  'momai:api': 'services/api.ts',
  'momai:constants': 'constants.ts'
}

function walkSourceFiles(dir, out = []) {
  let entriesInDir
  try {
    entriesInDir = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entriesInDir) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkSourceFiles(full, out)
    else if (entry.isFile() && /\.(tsx?|jsx?)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

function findUsedAliasSpecifiers() {
  const used = new Set()
  const pattern = /(?:from\s+|import\s+|import\(|require\()['"](momai:(?:registry|events|api|constants))['"]/g
  for (const file of walkSourceFiles(path.join(rootDir, 'src'))) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(pattern)) used.add(match[1])
  }
  return used
}

const momaiSrcCandidates = []
if (process.env.MOMAI_REPO_DIR?.trim()) {
  const envRoot = path.resolve(process.env.MOMAI_REPO_DIR.trim())
  momaiSrcCandidates.push(
    path.join(envRoot, 'apps/momai/src/renderer/src'),
    path.join(envRoot, 'src/renderer/src'),
    envRoot
  )
}
momaiSrcCandidates.push(
  path.resolve(rootDir, '../../../../src/renderer/src'),
  path.resolve(rootDir, '../momai/apps/momai/src/renderer/src'),
  path.resolve(rootDir, '../../momai/apps/momai/src/renderer/src')
)
const uniqueMomaiCandidates = [...new Set(momaiSrcCandidates.map((c) => path.resolve(c)))]
const momaiSrcDir = uniqueMomaiCandidates.find((candidate) => existsSync(candidate)) || uniqueMomaiCandidates[0]

const momaiAliases = Object.fromEntries(
  Object.entries(ALIAS_TARGETS).map(([specifier, rel]) => [specifier, path.join(momaiSrcDir, rel)])
)

if (entries.length > 0) {
  for (const specifier of findUsedAliasSpecifiers()) {
    const target = momaiAliases[specifier]
    if (!existsSync(target)) {
      fail(
        `UI sources import "${specifier}" but its MomAI alias target does not exist: ${target}. ` +
          `Searched MomAI renderer candidates: ${uniqueMomaiCandidates.join('; ')}. ` +
          'Set MOMAI_REPO_DIR to the MomAI repo root (or its apps/momai folder).'
      )
    }
  }
}

// --- Packaged asset imports (JSON + images) -----------------------------------
// assets/ files are already packaged in the ZIP and served by the host from
// the assets route, and the worker reads bible JSON from disk. Bundling them
// again would duplicate tens of MB in dist/, so imports of files under
// assets/ are replaced with tiny runtime modules that resolve the packaged
// file relative to the bundle: bundles live in dist/, assets are siblings,
// hence new URL('../assets/<rest>', import.meta.url).href. Static imports
// execute that fetch once at load (top-level await); dynamic imports stay
// code-split, so translated datasets/overlays only fetch when selected.
const ASSET_JSON_NAMESPACE = 'momai-asset-json-url'
const ASSET_FILE_NAMESPACE = 'momai-asset-file-url'

function assetImportUrl(relPosix) {
  return `new URL(${JSON.stringify(`../assets/${relPosix}`)}, import.meta.url).href`
}

const makeAssetUrlPlugin = {
  name: 'packaged-asset-urls',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /\.(json|png|jpe?g|svg)(?:\?.*)?$/i }, (args) => {
      if (!args.path.startsWith('.') && !path.isAbsolute(args.path)) return undefined
      const cleanPath = args.path.split('?')[0].split('#')[0]
      const resolved = path.resolve(args.resolveDir || rootDir, cleanPath)
      const rel = path.relative(assetsDir, resolved)
      if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return undefined
      if (!existsSync(resolved) || !statSync(resolved).isFile()) {
        return { errors: [{ text: `Asset import "${args.path}" resolved to "${resolved}" but the file does not exist` }] }
      }
      return {
        path: resolved,
        namespace: /\.json$/i.test(resolved) ? ASSET_JSON_NAMESPACE : ASSET_FILE_NAMESPACE
      }
    })
    pluginBuild.onLoad({ filter: /.*/, namespace: ASSET_JSON_NAMESPACE }, (args) => {
      const relPosix = path.relative(assetsDir, args.path).split(path.sep).join('/')
      return {
        contents: [
          `const response = await fetch(${assetImportUrl(relPosix)});`,
          `if (!response.ok) { throw new Error('Failed to load packaged asset JSON ' + ${JSON.stringify(`../assets/${relPosix}`)} + ' (' + response.status + ' ' + response.statusText + ')'); }`,
          'export default await response.json();'
        ].join('\n'),
        loader: 'js'
      }
    })
    pluginBuild.onLoad({ filter: /.*/, namespace: ASSET_FILE_NAMESPACE }, (args) => {
      const relPosix = path.relative(assetsDir, args.path).split(path.sep).join('/')
      return { contents: `export default ${assetImportUrl(relPosix)};`, loader: 'js' }
    })
  }
}

const makeHostGlobalsPlugin = {
  name: 'make-host-globals',
  setup(pluginBuild) {
    const mapGlobal = (filter, globalName, namespace) => {
      pluginBuild.onResolve({ filter }, (args) => {
        return { path: args.path, namespace }
      })
      pluginBuild.onLoad({ filter, namespace }, () => {
        return {
          contents: `module.exports = ${globalName};`,
          loader: 'js'
        }
      })
    }
    mapGlobal(/^react$/, 'window.React', 'react-global')
    mapGlobal(/^react-dom$/, 'window.ReactDOM', 'react-dom-global')
    mapGlobal(/^react\/jsx-runtime$/, 'window.JSXRuntime', 'react-jsx-runtime-global')
    mapGlobal(/^momai:sdk$/, 'window.MomAISDK', 'sdk-global')
  }
}

/** @type {import('esbuild').BuildOptions} */
const uiOptions = {
  entryPoints: entries.map((e) => ({ in: path.join(rootDir, e.in), out: e.out })),
  bundle: true,
  format: 'esm',
  // Enables lazy translation chunks: the six Bible datasets are only fetched
  // when the reader selects them instead of being inlined in every entry.
  splitting: true,
  jsx: 'automatic',
  jsxImportSource: 'react',
  target: 'es2022',
  platform: 'browser',
  minify: isProduction,
  sourcemap: !isProduction,
  outdir: distDir,
  logLevel: 'info',
  // Only non-assets JSON (e.g. locales) is bundled. Assets JSON/images are
  // intercepted by makeAssetUrlPlugin above; there is no dataurl loader.
  loader: {
    '.json': 'json'
  },
  nodePaths: [path.join(rootDir, 'node_modules')],
  plugins: [makeHostGlobalsPlugin, makeAssetUrlPlugin],
  alias: momaiAliases
}

// The packager excludes src/ and lib/ from the ZIP, so the background worker
// is bundled into a self-contained dist/runtime.js (the manifest points at it).
// Assets stay external because the worker reads them from disk at runtime,
// so this build intentionally does not use the packaged-asset URL plugin.
const workerOptions = {
  entryPoints: [path.join(rootDir, 'runtime.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  outfile: path.join(distDir, 'runtime.js'),
  sourcemap: !isProduction,
  logLevel: 'info',
  nodePaths: [path.join(rootDir, 'node_modules')]
}

async function buildAll() {
  if (entries.length > 0) {
    await build(uiOptions)
  } else {
    console.log('[momai-biblia-sagrada:build] No UI entries in manifest.')
  }
  await build(workerOptions)
  console.log(
    '[momai-biblia-sagrada:build] Built →',
    [...entries.map((e) => `${e.out}.js`), 'runtime.js'].join(', ')
  )
}

// Clean dist/ before every run (initial build in watch mode included) so
// stale chunks and sourcemaps never survive into the packaged ZIP. Watch
// rebuilds overwrite in place; restart watch to purge chunks orphaned by
// later refactors.
cleanDist()

if (process.argv.includes('--watch')) {
  const contexts = []
  if (entries.length > 0) contexts.push(await context(uiOptions))
  contexts.push(await context(workerOptions))
  await Promise.all(contexts.map((ctx) => ctx.watch()))
  console.log('[momai-biblia-sagrada:build] Watching for changes...')
} else {
  await buildAll()
}
