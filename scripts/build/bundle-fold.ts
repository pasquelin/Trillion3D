import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Metafile, Plugin, PluginBuild } from 'esbuild'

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
export const CORE_LINK = 'trillion3d:core'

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
export const linkedToCore = (source: string) => linkedTo(source, CORE_LINK)

/** `source` importing besides the module `link` names: appended, so no line moves. */
const linkedTo = (source: string, link: string) => `${source}\nimport "${link}";\n`

/** The module each renderer family imports (`RENDERER_FAMILIES`), which re-exports the renderer's:
 *  the plugin makes it. The renderer is fetched before any of them, so the import evaluates
 *  nothing; but every module the renderer holds is then one each of them reaches, which esbuild
 *  writes into one chunk with the renderer's own, never one per set of rows that share it. */
const RENDERER_LINK = 'trillion3d:renderer'

/**
 * `source` importing each module of `hoisted`, by its path, with no name (`import {} from`), so the
 * bundle writes each into the file of `source`'s module, never into a chunk of the modules that
 * share it: what `sharedBeside` found. esbuild places a whole module in the chunk of the entries
 * that reach it, but keeps only the exports some module reads: a namespace kept by an export would
 * keep every one, read or not, in the renderer the first image waits for. An import with no name
 * is no bare import, which esbuild drops from a package that declares no effects. Appended, so no
 * line moves; `source` as it is where nothing is hoisted.
 */
export function hoistedInto(source: string, hoisted: readonly string[]) {
  if (!hoisted.length) return source
  const imports = hoisted.map((path) => `import {} from ${JSON.stringify(path)};`)
  return `${source}\n${imports.join('\n')}\n`
}

/** `entry`, an output of a build, and every output it imports statically, at any depth, by their
 *  names in `outputs`, in the order a browser meets them: what it fetches before `entry` runs. A
 *  chunk imported on demand (`import()`) is left to the code that asks it. */
export function staticClosure(outputs: Metafile['outputs'], entry: string): string[] {
  const seen = new Set<string>()
  const visit = (path: string) => {
    if (seen.has(path) || !outputs[path]) return
    seen.add(path)
    for (const { path: next, kind } of outputs[path].imports)
      if (kind === 'import-statement') visit(next)
  }
  visit(entry)
  return [...seen]
}

/**
 * The modules a host's members share beside it, in the build `metafile` made from `root`: those of
 * every chunk that is no entry's own, that `host` (an entry's module, by its path) does not import
 * statically, and that only entries `member` accepts reach statically — each by its path, an
 * entry's module apart, and one that `may` refuses, or that imports statically one it refuses,
 * apart: hoisted, a module brings what it imports. A first build, written nowhere, finds them; the
 * second hoists them into the host (`hoistedInto`): one file where esbuild made one per set of
 * members that reach them.
 */
export function sharedBeside(
  metafile: Pick<Metafile, 'outputs' | 'inputs'>,
  { root, host, member, may = () => true }: SharedHost,
) {
  const { outputs } = metafile
  const entry = (file: string) => {
    const point = outputs[file]?.entryPoint
    return point === undefined ? undefined : resolve(root, point)
  }
  const reached = (file: string) => new Set(staticClosure(outputs, file))
  const files = Object.keys(outputs)
  const hosting = files.find((file) => entry(file) === host)
  if (!hosting) return []
  const held = reached(hosting)
  const entries = new Set<string>()
  const reachers = new Map<string, string[]>()
  for (const file of files) {
    const point = entry(file)
    if (point === undefined) continue
    entries.add(point)
    if (file === hosting) continue
    for (const one of reached(file)) {
      const all = reachers.get(one)
      if (all) all.push(point)
      else reachers.set(one, [point])
    }
  }
  const shared = files.flatMap((file) =>
    entry(file) !== undefined || held.has(file) || !reachers.get(file)?.every(member)
      ? []
      : Object.keys(outputs[file]!.inputs).map((input) => resolve(root, input)),
  )
  // A module refuses where it, or one it imports statically at any depth, is one `may` refuses:
  // walked back from each refused module through its importers, so a cycle needs no answer of a
  // module still under way.
  const importers = new Map<string, string[]>()
  for (const [input, { imports }] of Object.entries(metafile.inputs))
    for (const { path: next, kind } of imports) {
      if (kind !== 'import-statement') continue
      const target = resolve(root, next)
      const all = importers.get(target)
      if (all) all.push(resolve(root, input))
      else importers.set(target, [resolve(root, input)])
    }
  const modules = new Set([
    ...Object.keys(metafile.inputs).map((input) => resolve(root, input)),
    ...importers.keys(),
  ])
  const refused = new Set<string>()
  const walk = [...modules].filter((path) => existsSync(path) && !may(path))
  for (let path = walk.pop(); path !== undefined; path = walk.pop()) {
    if (refused.has(path)) continue
    refused.add(path)
    walk.push(...(importers.get(path) ?? []))
  }
  return [...new Set(shared)].filter(
    (path) => existsSync(path) && !entries.has(path) && !refused.has(path),
  )
}

/** Where `sharedBeside` reads a build: the folder its paths are named from (esbuild's
 *  `absWorkingDir`), the host entry's module and the entries that are its members, each by its
 *  module's path. */
export interface SharedHost {
  readonly root: string
  readonly host: string
  readonly member: (entry: string) => boolean
  /** Whether the host may hold a module, by its path: any, unless told. */
  readonly may?: (path: string) => boolean
}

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
 * what `sharedBeside` found its families share beside it), and naming every URL a module names by
 * its own from `root`, where the bundle is written (`rebasedUrls`).
 */
export function foldPlugin(root: string, hoisted: readonly string[] = []): Plugin {
  const families = Object.values(FAMILY_MODULES)
    .flat()
    .map((path) => resolve(root, path))
  const core = resolve(root, CORE_ENTRY)
  const renderer = rendererModule(root)
  const member = rendererMember(root)
  return {
    name: 'fold-dynamic-imports',
    setup(build) {
      reExported(build, CORE_LINK, core)
      reExported(build, RENDERER_LINK, renderer)
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => {
        let contents = foldDynamicImports(await rebasedFile(path, root), (specifier) =>
          families.includes(resolve(dirname(path), specifier)),
        )
        if (path === renderer) contents = hoistedInto(contents, hoisted)
        if (member(path)) contents = linkedTo(contents, RENDERER_LINK)
        if (path === core || families.includes(path)) contents = linkedToCore(contents)
        return { contents, loader: 'js' }
      })
    },
  }
}

/** `link` resolved, in the build `build`, to a module that re-exports `module`, by its path. */
function reExported(build: PluginBuild, link: string, module: string) {
  build.onResolve({ filter: new RegExp(`^${link}$`) }, () => ({ path: link, namespace: link }))
  build.onLoad({ filter: /.*/, namespace: link }, () => ({
    contents: `export * from ${JSON.stringify(`./${basename(module)}`)};`,
    resolveDir: dirname(module),
    loader: 'js',
  }))
}

/** Any dynamic import a source names, a type's `import('…')` among them. */
const ANY_DYNAMIC_IMPORT = /\bimport\(/

/** A host's build of the engine from its sources (`sourceFoldPlugin`). */
export interface SourceFold {
  /** The folder the build's paths are named from (esbuild's `absWorkingDir`). */
  readonly root: string
  /** The core's entry, by its path under `root`: the host's module that holds the engine. */
  readonly entry: string
  /** Whether a source is a family's module (`FAMILY_MODULES`), by its real path. */
  readonly families: { has(path: string): boolean }
  /** The engine's `packages/` folder, by its real path, as esbuild names a module. */
  readonly packages: string
  /** The modules several families share beside the core (`sharedBeside`), hoisted into its entry. */
  readonly hoisted?: readonly string[]
}

/**
 * The esbuild plugin of a host that builds the engine from its sources rather than its built
 * modules, folded as `foldPlugin` folds them: every dynamic import of an engine module but a
 * family's folded into the module (`foldDynamicImports`), its types stripped first, since a type
 * may name a module by `import('…')`; the core's entry and each family linked to the core
 * (`linkedToCore`); the modules of `hoisted` hoisted into the core's entry (`hoistedInto`), its
 * types stripped first too, since TypeScript drops an import that binds no name.
 */
export function sourceFoldPlugin({
  root,
  entry,
  families,
  packages,
  hoisted = [],
}: SourceFold): Plugin {
  const core = resolve(root, entry)
  return {
    name: 'source-fold',
    setup(build) {
      reExported(build, CORE_LINK, core)
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        const linked = path === core || families.has(path)
        const engine = !relative(packages, path).startsWith('..')
        if (!linked && !engine) return undefined
        let source = await readFile(path, 'utf8')
        const folds = engine && ANY_DYNAMIC_IMPORT.test(source)
        // TypeScript drops an import that binds no name, so a hoisting entry is JavaScript first.
        const hoists = path === core && hoisted.length > 0
        if (!linked && !folds) return undefined
        if (folds || hoists)
          source = (await build.esbuild.transform(source, { loader: 'ts', sourcefile: path })).code
        if (folds)
          source = foldDynamicImports(source, (specifier) =>
            families.has(resolve(dirname(path), specifier)),
          )
        if (hoists) source = hoistedInto(source, hoisted)
        if (linked) source = linkedToCore(source)
        return { contents: source, loader: folds || hoists ? 'js' : 'ts' }
      })
    },
  }
}
