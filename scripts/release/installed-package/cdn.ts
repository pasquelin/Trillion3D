import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { runInstalledBrowser } from './browser.ts'
import type { InstalledBrowserProof } from './browser-result.ts'
import { missingBeside, PHYSICS_RULE, unresolvedUrls, type EmittedChunk } from './beside.ts'
import { BUNDLE_ENTRY } from '../../build/build-bundle.ts'
import { FAMILY_MODULES, familyChunks, type Family } from '../../build/bundle-fold.ts'
import type { Run } from './contracts.ts'
import { filesUnder, underFolder } from '../../git/repository-files.ts'

/** Where the fixture server serves the unpacked archive, as a CDN serves a package's files. */
const CDN_PATH = '/cdn/package/dist'

/** What a chunk of the CDN bundle finds beside it: the workers it starts (`besideModule`). The
 *  WebAssembly modules it fetches by its own URL are found where the URL points
 *  (`unresolvedUrls`), the module tree's one copy; a bundle that names none lost the code that
 *  loads them. */
const CDN_RULES = [
  { marker: 'kernels.wasm', beside: [] },
  { marker: PHYSICS_RULE.marker, beside: ['physicsWorker.js'] },
]

/** The name a chunk starts the physics worker by (`besideModule('physicsWorker', …)`), quoted:
 *  the core names `physicsWorker.js` too, in its build provenance, and starts nothing. */
const STARTS_PHYSICS = /["']physicsWorker["']/

/** The bundle's physics among its `files` (paths under `dist/`): the worker and modules, wherever
 *  the package ships them (`beside.ts`), and every chunk of `chunks` that starts them. A page that
 *  enables no physics requests none of them. */
export function physicsFiles(files: string[], chunks: EmittedChunk[]): string[] {
  const beside = PHYSICS_RULE.beside
  const starting = chunks.filter(({ text }) => STARTS_PHYSICS.test(text)).map(({ path }) => path)
  return [...new Set([...files.filter((path) => beside.includes(basename(path))), ...starting])]
}

/** The bundle's other optional families (`build/bundle-fold.ts`): the chunk of each one's code, by
 *  family. A plain scene — no particle, transmission, deformation, effect, guide, diagnostic view
 *  nor measurement — requests none of them. */
export function familyFiles(dist: string) {
  const families = (Object.keys(FAMILY_MODULES) as Family[]).filter((name) => name !== 'physics')
  return families.map((family) => ({
    family,
    files: familyChunks(dist, family).flatMap(({ chunk }) => (chunk ? [chunk] : [])),
  }))
}

/** The requests of a proof page among `files` of the bundle served at `CDN_PATH`. */
const requested = (paths: string[], files: string[]) => {
  const served = new Set(files.map((name) => `${CDN_PATH}/${name}`))
  return paths.filter((path) => served.has(path))
}

/** The CDN bundle unpacked from the archive: its `dist/`, every file under it, its chunks. */
export interface UnpackedCdn {
  dist: string
  files: string[]
  chunks: EmittedChunk[]
}

/**
 * The packed archive unpacked under the fixture's `cdn/`, its `dist/` checked: the core module,
 * beside each chunk the workers it starts, and every file a chunk fetches by its own URL where the
 * URL points. Returns that `dist/`, its files and its chunks.
 */
export function unpackCdn(fixture: string, run: Run): UnpackedCdn {
  const archive = readdirSync(fixture).find((name) => name.endsWith('.tgz'))
  if (!archive) throw new Error('no packed archive in the fixture')
  mkdirSync(join(fixture, 'cdn'), { recursive: true })
  // Relative paths: the GNU tar of Git Bash on Windows reads `C:` as a remote host.
  run('tar', ['-xzf', archive, '-C', 'cdn'], fixture)
  const dist = join(fixture, 'cdn/package/dist')
  const files = filesUnder(dist).map((path) => underFolder(dist, path))
  if (!files.includes(BUNDLE_ENTRY)) throw new Error('archive has no CDN bundle')
  const chunks = files
    .filter((path) => path.endsWith('.js') && !path.includes('/'))
    .map((path) => ({ path, text: readFileSync(join(dist, path), 'utf8') }))
  const missing = [...missingBeside(chunks, files, CDN_RULES), ...unresolvedUrls(chunks, files)]
  if (missing.length) throw new Error(`CDN bundle: ${missing.join('; ')}`)
  return { dist, files, chunks }
}

/**
 * The page on `127.0.0.1` loads the bundle through an `importmap` from `localhost`, another
 * origin, as it would from jsDelivr or unpkg: one import, the engine's workers started across
 * origins. No request reaches the installed `node_modules`, none an optional family's.
 */
export async function proveCdnBrowser({
  fixture,
  packageName,
  unpacked: { dist, files, chunks },
  ...urls
}: {
  fixture: string
  packageName: string
  unpacked: UnpackedCdn
  manifestUrl: string
  replayUrl: string
}): Promise<InstalledBrowserProof & { physicsRequests: string[]; familyRequests: string[] }> {
  const html = (port: number) => {
    const imports = { [packageName]: `http://localhost:${port}${CDN_PATH}/${BUNDLE_ENTRY}` }
    return `<!doctype html><canvas id="primer"></canvas><canvas id="replay"></canvas><script type="importmap">${JSON.stringify({ imports })}</script>`
  }
  const proof = await runInstalledBrowser({
    root: fixture,
    html,
    moduleName: packageName,
    pageWorkerPath: `${CDN_PATH}/pageWorker.js`,
    integrationWorkerPath: `${CDN_PATH}/pageIntegrationWorker.js`,
    commonWorkerPath: '/common-worker.js',
    ...urls,
  })
  const paths = proof.requests.map(({ path }) => path)
  const fetched = [
    { family: 'physics', files: physicsFiles(files, chunks) },
    ...familyFiles(dist),
  ].map(({ family, files: own }) => ({ family, paths: requested(paths, own) }))
  for (const { family, paths: made } of fetched)
    if (made.length) throw new Error(`a scene without ${family} fetched ${made.join(', ')}`)
  const [physics, ...others] = fetched
  return {
    ...proof,
    physicsRequests: physics.paths,
    familyRequests: others.flatMap(({ paths: made }) => made),
  }
}
