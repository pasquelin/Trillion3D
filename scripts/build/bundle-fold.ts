import { readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Plugin } from 'esbuild'
import {
  CORE_LINK,
  RENDERER_LINK,
  foldDynamicImports,
  hoistedInto,
  linkedTo,
  linkedToCore,
  reExported,
  rebasedFile,
} from './bundle-rewrite.ts'
import { RENAMED_MODULE, withPackedNames } from './bundle-tables.ts'

// The hosts that build the engine import these from here (`#engine/scripts/build/bundle-fold.ts`).
export { sourceFoldPlugin } from './bundle-rewrite.ts'
export { staticClosure } from './bundle-hoist.ts'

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
  waterSight: ['sdk-browser/src/modules/water/sight/waterSight.js'],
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
 * The families only the renderer asks, once its code has arrived: the rows of its pass slots
 * (`sdk-browser/src/frame/slots/table.ts`), each fetched by the first image that wants it, and the
 * code its page cache, its blend pipelines and its effect chain ask. Each is linked to the
 * renderer's module (`rendererFold`), as every family is to the core: what it shares with the
 * renderer is the renderer's, one file, never a chunk per set of rows that share it.
 */
export const RENDERER_FAMILIES = [
  'pageInstall',
  'transmission',
  'effects',
  'ambientOcclusion',
  'autoExposure',
  'bounce',
  'cubeCaptures',
  'debugViews',
  'decals',
  'displacement',
  'fog',
  'grassBlades',
  'hair',
  'marks',
  'pathTracing',
  'planarReflections',
  'reflections',
  'sampledLights',
  'shadows',
  'sky',
  'sortedTranslucency',
  'subsurface',
  'translucentLightVolume',
  'volumes',
  'water',
] as const satisfies readonly Family[]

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

/** The renderer's module under `root`: the `webgpu` family's. */
export const rendererModule = (root: string) => resolve(root, FAMILY_MODULES.webgpu[0])

/** Whether `entry`, a module's path under `root`, is a renderer family's (`RENDERER_FAMILIES`). */
export function rendererMember(root: string) {
  const members = new Set(
    RENDERER_FAMILIES.flatMap((family) =>
      FAMILY_MODULES[family].map((path) => resolve(root, path)),
    ),
  )
  return (entry: string) => members.has(entry)
}

/**
 * The esbuild plugin folding every dynamic import under `root` but the families', the core's entry
 * and each family linked to the core (`linkedToCore`), each renderer family linked to the renderer
 * too (`RENDERER_LINK`), the modules of `hoisted` hoisted into the renderer's module (`hoistedInto`,
 * what `sharedBeside` found its families share beside it), naming every URL a module names by its
 * own from `root`, where the bundle is written (`rebasedUrls`), and packing the table of the names
 * the engine renamed (`withPackedNames`).
 */
export function foldPlugin(root: string, hoisted: readonly string[] = []): Plugin {
  const families = Object.values(FAMILY_MODULES)
    .flat()
    .map((path) => resolve(root, path))
  const core = resolve(root, CORE_ENTRY)
  const renderer = rendererModule(root)
  const member = rendererMember(root)
  const renamed = resolve(root, RENAMED_MODULE)
  return {
    name: 'fold-dynamic-imports',
    setup(build) {
      reExported(build, CORE_LINK, core)
      reExported(build, RENDERER_LINK, renderer)
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => {
        let contents = foldDynamicImports(await rebasedFile(path, root), (specifier) =>
          families.includes(resolve(dirname(path), specifier)),
        )
        if (path === renamed) contents = withPackedNames(contents)
        if (path === renderer) contents = hoistedInto(contents, hoisted)
        if (member(path)) contents = linkedTo(contents, RENDERER_LINK)
        if (path === core || families.includes(path)) contents = linkedToCore(contents)
        return { contents, loader: 'js' }
      })
    },
  }
}
