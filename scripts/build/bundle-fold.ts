import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Plugin } from 'esbuild'

/** The module a page imports, under `dist/`: the core, from which every family is fetched. */
export const CORE_ENTRY = 'sdk/browser.js'

/** The CDN bundle's chunks, each named after the module it holds: `trillion3d-<module>-<hash>.js`. */
export const CHUNK_PREFIX = 'trillion3d-'

/** The optional families (`sdk-browser/src/session/host/families.ts`), each one module that stays a chunk
 *  of its own in the CDN bundle, fetched on first use: a family of several modules would share code
 *  with the core in as many more chunks. A scene that uses none of them fetches none. */
export const FAMILY_MODULES = {
  webgpu: ['sdk-browser/src/frame/backend/webgpuCode.js'],
  physics: ['sdk-browser/src/physics/session/session.js'],
  debris: ['sdk-browser/src/physics/debris/sessionDebris.js'],
  ragdoll: ['sdk-browser/src/physics/ragdoll/ragdollCode.js'],
  ragdollCatalogue: ['sdk-browser/src/physics/ragdoll/catalogueCode.js'],
  ragdollStage: ['sdk-browser/src/physics/ragdoll/ragdollStage.js'],
  animationGraph: ['sdk-browser/src/animation/graphCode.js'],
  particles: ['sdk-browser/src/modules/particles/particleCode.js'],
  terrain: ['sdk-browser/src/modules/terrain/terrainCode.js'],
  terrainGrass: ['sdk-browser/src/modules/terrain/grass/grassCode.js'],
  transmission: ['sdk-browser/src/blend/transmission/family.js'],
  deformation: ['sdk-browser/src/modules/deformation/deformationCode.js'],
  effects: ['sdk-browser/src/modules/effects/effectCode.js'],
  guides: ['sdk-browser/src/modules/guides/guideCode.js'],
  transformControls: ['sdk-browser/src/modules/guides/transform/transformCode.js'],
  diagnostics: ['sdk-browser/src/diagnostic/see/viewCode.js'],
  measurement: ['sdk-browser/src/measurement/measurementCode.js'],
  benchmark: ['sdk-browser/src/modules/benchmark/hardwareBenchmark.js'],
  worldStream: ['sdk-browser/src/geometry/hlod/worldRootPages.js'],
  statsPanel: ['sdk-browser/src/modules/stats/panel/panel.js'],
  loadingIndicator: ['sdk-browser/src/session/world/loading/indicator.js'],
  sceneDrive: ['sdk-browser/src/scene/drive/scene.js'],
  pageWork: ['sdk-browser/src/geometry/work/workCode.js'],
  pageCodec: ['sdk-browser/src/geometry/codec/geometryPage.js'],
  session: ['sdk-browser/src/session/explorer.js'],
  manifestLoad: ['sdk-browser/src/scene/manifestLoad.js'],
  pageInstall: ['sdk-browser/src/geometry/pages/install/installCode.js'],
  sceneRead: ['sdk-browser/src/session/saved/read.js'],
  gltfExport: ['sdk-browser/src/modules/gltfExport/export.js'],
  browserCompiler: ['sdk-browser/src/compiler/pageCompile.js'],
  materialGraph: ['sdk-browser/src/materials/graph/graphCode.js'],
  graphPreview: ['sdk-browser/src/materials/graph/preview/previewRun.js'],
  splineMesh: ['sdk-browser/src/api/splineMeshCode.js'],
  lightProfile: ['sdk-browser/src/modules/lightProfiles/ies/iesCode.js'],
  ambientOcclusion: ['sdk-browser/src/modules/ambientOcclusion/aoCode.js'],
  pathTracing: ['sdk-browser/src/modules/pathTracing/pathTracingCode.js'],
  volumes: ['sdk-browser/src/modules/volumes/volumesCode.js'],
  decals: ['sdk-browser/src/modules/decals/decalCode.js'],
  grassBlades: ['sdk-browser/src/modules/terrain/grass/blades/bladesCode.js'],
  marks: ['sdk-browser/src/modules/marks/markCode.js'],
  subsurface: ['sdk-browser/src/modules/subsurface/subsurfaceCode.js'],
  sampledLights: ['sdk-browser/src/modules/sampledLights/sampledLightsCode.js'],
  water: ['sdk-browser/src/modules/water/passes/waterCode.js'],
  fog: ['sdk-browser/src/modules/fog/fogCode.js'],
  translucentLightVolume: [
    'sdk-browser/src/modules/translucentLightVolume/translucentLightVolumeCode.js',
  ],
  sortedTranslucency: ['sdk-browser/src/modules/sortedTranslucency/sortedTranslucencyCode.js'],
  cubeCaptures: ['sdk-browser/src/modules/cubeCaptures/cubeCapturesCode.js'],
  planarReflections: ['sdk-browser/src/modules/planarReflections/planarReflectionsCode.js'],
  reflections: ['sdk-browser/src/modules/reflections/reflectionsCode.js'],
  bounce: ['sdk-browser/src/modules/bounce/bounceCode.js'],
  shadows: ['sdk-browser/src/modules/shadows/shadowsCode.js'],
  sky: ['sdk-browser/src/modules/sky/skyCode.js'],
  hair: ['sdk-browser/src/modules/hair/hairCode.js'],
  autoExposure: ['sdk-browser/src/modules/autoExposure/autoExposureCode.js'],
  displacement: ['sdk-browser/src/modules/displacement/displacementCode.js'],
  debugViews: ['sdk-browser/src/modules/instruments/debugViewsCode.js'],
  cinematics: ['sdk-browser/src/cinematics/cinematicsCode.js'],
  audio: ['sdk-browser/src/modules/audio/audioCode.js'],
  pageAudio: ['sdk-browser/src/api/pageAudioCode.js'],
  modelCopies: ['sdk-browser/src/session/world/models/modelCopiesCode.js'],
  modelImages: ['sdk-browser/src/session/world/models/modelImagesCode.js'],
  modelArrival: ['sdk-browser/src/session/world/models/modelArrivalCode.js'],
  assemblies: ['sdk-browser/src/session/world/assemblies/assemblies.js'],
  modelSurface: ['sdk-browser/src/modules/foliage/surfaceCode.js'],
  modelCapture: ['sdk-browser/src/api/capture/modelCapture.js'],
  fields: ['sdk-browser/src/api/fieldsCode.js'],
  avatar: ['sdk-browser/src/modules/avatar/avatarCode.js'],
  headless: ['sdk-browser/src/api/headlessCode.js'],
  partition: ['sdk-browser/src/modules/worldGrid/partitionCode.js'],
}
export type Family = keyof typeof FAMILY_MODULES

/**
 * The chunk of each module of `family` in the bundle at `dist`, `undefined` where the build made
 * none: a module the core imports statically is folded into it. `entries`, the build's chunks by
 * the module each was made for (`entryChunks`, `build-bundle.ts`, from its metafile), names each
 * exactly. Without it, a chunk is known by its name alone, its module's base name, which two
 * modules may share (`animation/graphCode.js`, `materials/graph/graphCode.js`): of the chunks so
 * named — one only, where the core folded the other's module —, the one whose source map lists
 * the module (`mapLists`).
 */
export function familyChunks(dist: string, family: Family, entries?: ReadonlyMap<string, string>) {
  const files = entries ? [] : readdirSync(dist)
  return FAMILY_MODULES[family].map((path) => {
    const module = basename(path, '.js')
    if (entries) return { module, chunk: entries.get(path) }
    const name = `${CHUNK_PREFIX}${module}-`
    const named = files.filter(
      (file) => file.startsWith(name) && /^[A-Z0-9]+\.js$/.test(file.slice(name.length)),
    )
    const chunk = sharesName(path) ? named.find((file) => mapLists(dist, file, path)) : named[0]
    return { module, chunk }
  })
}

/** The name the core's build defines as the table of every family's chunk (`chunkPlaceholders`),
 *  which `sdk-browser/src/session/host/families.ts` reads. */
export const FAMILY_CHUNKS_DEFINE = '__TRILLION3D_FAMILY_CHUNKS__'

/** The digits of a placeholder's hash: none is one of esbuild's (`A`–`Z`, `2`–`7`). */
const PLACEHOLDER_DIGITS = '0189'
/** The length of the hash esbuild gives a chunk's name (`chunkNames`, `[hash]`). */
const CHUNK_HASH_LENGTH = 8
/** Any placeholder of `chunkPlaceholders`, wherever a file holds one. */
export const PLACEHOLDER = new RegExp(
  `${CHUNK_PREFIX}\\w+-[${PLACEHOLDER_DIGITS}]{${CHUNK_HASH_LENGTH}}\\.js`,
  'g',
)

/**
 * Each family's chunk name with a placeholder for its hash, by family: the table the core's build
 * defines (`FAMILY_CHUNKS_DEFINE`) before any hash is known, its hashes written once the chunks are
 * (`filledChunkNames`, `build-bundle.ts`). Each placeholder is its family's own — the index of the
 * family in `PLACEHOLDER_DIGITS` — and as long as the name it stands for: no line or column of the
 * bundle moves, its source map stays true. A family whose module the core holds has its
 * placeholder blanked (`filledChunkNames`): no chunk.
 */
export function chunkPlaceholders(): Record<Family, string> {
  const families = Object.keys(FAMILY_MODULES) as Family[]
  return Object.fromEntries(
    families.map((family, index) => {
      let hash = ''
      for (let n = index, i = 0; i < CHUNK_HASH_LENGTH; i++, n = Math.floor(n / 4))
        hash = PLACEHOLDER_DIGITS[n % 4] + hash
      const module = basename(FAMILY_MODULES[family][0], '.js')
      return [family, `${CHUNK_PREFIX}${module}-${hash}.js`]
    }),
  ) as Record<Family, string>
}

/** Whether the module of another family has the base name of `path`: their chunks then share
 *  their name but its hash, and one of them alone in a bundle may be either's. */
const sharesName = (path: string) =>
  Object.values(FAMILY_MODULES)
    .flat()
    .filter((module) => basename(module) === basename(path)).length > 1

/** Whether the source map of the chunk `file` at `dist` lists `source`, a path under `dist` as the
 *  map names its sources. The build writes a map beside every chunk. */
function mapLists(dist: string, file: string, source: string) {
  const map = readFileSync(join(dist, `${file}.map`), 'utf8')
  return (JSON.parse(map) as { sources: readonly string[] }).sources.includes(source)
}

const DYNAMIC_IMPORT = /\bimport\((["'])(\.{1,2}\/[^"']+)\1\)/g

/**
 * `source` with every relative `import('…')` whose target `keep` refuses folded into the module: a
 * namespace import appended at the end — import declarations are hoisted, so no line moves and the
 * source map stays true — and the call resolved to it. esbuild makes a chunk of every dynamic
 * import; folded, the engine's own ones (the decoder's fallbacks) stay inside the core module.
 */
export function foldDynamicImports(source: string, keep: (specifier: string) => boolean): string {
  const hoisted: string[] = []
  const body = source.replace(DYNAMIC_IMPORT, (call, _quote: string, specifier: string) => {
    if (keep(specifier)) return call
    const name = `__folded${hoisted.length}`
    hoisted.push(`import * as ${name} from ${JSON.stringify(specifier)};`)
    return `Promise.resolve(${name})`
  })
  return hoisted.length ? `${body}\n${hoisted.join('\n')}\n` : body
}

/** The module the core's entry and every family import (`linkedToCore`), which re-exports the
 *  entry: the plugin makes it. */
const CORE_LINK = 'trillion3d:core'

/**
 * `source`, the core entry's or a family module's, importing besides the module that re-exports the
 * core's entry (`CORE_LINK`). A family is fetched by the core, evaluated before it, so the import
 * evaluates nothing; but every module the core holds is then one each family reaches, and esbuild
 * writes them all into one chunk, where it splits them by the set of families that share each —
 * some hundred files a page fetches before its first image. The link is a module of its own, never
 * one the package declares free of effects, whose bare import esbuild would drop; the core's entry
 * imports it too, so that it lands in the core's chunk, not one of its own. Appended, as import
 * declarations are hoisted: no line moves, the source map stays true.
 */
export const linkedToCore = (source: string) => `${source}\nimport "${CORE_LINK}";\n`

/** A URL a module names by its own, `new URL('./x', import.meta.url)`, its first argument a
 *  relative string literal, over any lines. */
export const OWN_URL = /new URL\(\s*(["'])(\.{1,2}\/[^"'\n]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g

/**
 * `source`, the module at `path`, with every URL it names by its own (`OWN_URL`) named from `root`,
 * the folder the bundle's files are written to: the file stays the one the module tree ships, its
 * one copy in the package (`./sdk-browser/src/wasm/kernels.wasm`). A call keeps its line.
 */
function rebasedUrls(source: string, path: string, root: string) {
  return source.replace(OWN_URL, (_call, quote: string, specifier: string) => {
    const target = relative(root, resolve(dirname(path), specifier)).replaceAll('\\', '/')
    return `new URL(${quote}./${target}${quote}, import.meta.url)`
  })
}

/** The module at `path` as read, its own URLs named from `root` (`rebasedUrls`). */
const rebasedFile = async (path: string, root: string) =>
  rebasedUrls(await readFile(path, 'utf8'), path, root)

/** The esbuild plugin of a bundle written to `root` whose modules are folded by none: every URL a
 *  module names by its own named from `root` (`rebasedUrls`). The workers' build takes it. */
export function ownUrlsPlugin(root: string): Plugin {
  return {
    name: 'own-urls',
    setup(build) {
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => ({
        contents: await rebasedFile(path, root),
        loader: 'js',
      }))
    },
  }
}

/** The esbuild plugin folding every dynamic import under `root` but the families', the core's entry
 *  and each family linked to the core (`linkedToCore`), and naming every URL a module names by its
 *  own from `root`, where the bundle is written (`rebasedUrls`). */
export function foldPlugin(root: string): Plugin {
  const families = Object.values(FAMILY_MODULES)
    .flat()
    .map((path) => resolve(root, path))
  const core = resolve(root, CORE_ENTRY)
  return {
    name: 'fold-dynamic-imports',
    setup(build) {
      build.onResolve({ filter: new RegExp(`^${CORE_LINK}$`) }, () => ({
        path: CORE_LINK,
        namespace: CORE_LINK,
      }))
      build.onLoad({ filter: /.*/, namespace: CORE_LINK }, () => ({
        contents: `export * from ${JSON.stringify(`./${basename(core)}`)};`,
        resolveDir: dirname(core),
        loader: 'js',
      }))
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => {
        const folded = foldDynamicImports(await rebasedFile(path, root), (specifier) =>
          families.includes(resolve(dirname(path), specifier)),
        )
        return {
          contents: path === core || families.includes(path) ? linkedToCore(folded) : folded,
          loader: 'js',
        }
      })
    },
  }
}
