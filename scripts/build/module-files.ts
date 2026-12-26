// What each engine module publishes in a build: the files a page asks only while the module runs
// (`MODULE_FILES`), and the files of a build that only modules reach (`filesOfModules`). Declared
// build-side, so no bundle holds a byte of it; importable alone by another repository's build
// script under Node's type stripping: its value imports are `node:` modules and the build's own
// lists (`bundle-fold.ts`, `workers.ts`), its product imports types alone.
import type { EngineModuleName } from '../../packages/sdk-core/src/modules/table.ts'
import { FAMILY_MODULES, type Family } from './bundle-fold.ts'
import { WORKERS } from './workers.ts'

/** What a module alone asks for, each named as the build's own lists name it. */
export interface ModuleFiles {
  /** Its code families (`FAMILY_MODULES`), each fetched by a page only while the module runs. */
  readonly families: readonly Family[]
  /** Its workers, by their entry's built path (`WORKERS`), started only while it runs. */
  readonly workers: readonly string[]
  /** Its resources, by their built path, where the module tree and the bundle both find them
   *  (`RESOURCES`, `build-bundle.ts`), fetched only while it runs. */
  readonly resources: readonly string[]
}

/**
 * The files of each module (`ENGINE_MODULES`): the families, workers and resources a world asks
 * only while that module runs, and that no other module asks — a module that is off never asks
 * them (`docs/engine/modules/switches-and-files.md`, "Files"), so a host may leave them out. A module of the table
 * without a row, or a family absent from `FAMILY_MODULES`, fails the type check; a worker or a
 * resource absent from the build's lists, or a file two modules declare, fails
 * `module-files.test.ts`. A file a world may ask while its module is off is not declared: the
 * ragdolls' families, which `model.ragdoll()` and the ragdoll tools fetch whether the physics
 * runs or not, and the animation's graph and cinematics, which the page's makers fetch whatever a
 * world says.
 */
export const MODULE_FILES = {
  // A world whose sky is off asks neither its code nor the clouds' pictures, which only its code
  // reads.
  sky: {
    families: ['sky'],
    workers: [],
    resources: [
      'sdk-browser/src/modules/sky/clouds/cloudPattern.bin',
      'sdk-browser/src/modules/sky/clouds/cloudNoise.bin',
    ],
  },
  stats: { families: ['statsPanel'], workers: [], resources: [] },
  physics: {
    families: ['physics'],
    workers: ['sdk-browser/src/physics/physicsWorker.js'],
    resources: [
      'sdk-browser/src/physics/joltPhysics.wasm',
      'sdk-browser/src/physics/joltPhysicsThreads.wasm',
    ],
  },
  terrain: { families: ['terrain', 'terrainGrass', 'grassBlades'], workers: [], resources: [] },
  particles: { families: ['particles'], workers: [], resources: [] },
  // A world whose audio is off asks it not, nor does `loader.sound`, which decodes through the
  // page's audio (`pageAudio`), no module's. No worker, no worklet.
  audio: { families: ['audio'], workers: [], resources: [] },
  // None: the graph's and the cinematics' families are fetched by `animation.graph`,
  // `animation.sequence`, `animation.curve` and `camera.cine`, which name no world, whatever the
  // module says, and the mixers' rich update by a mixer no world holds, or the ragdolls' family.
  animation: { families: [], workers: [], resources: [] },
  // A world whose effects are off, or whose chain holds no pass that can draw, asks it not; the
  // post-process materials the chain holds draw without it.
  effects: { families: ['effects'], workers: [], resources: [] },
  // A world whose benchmark is off asks neither: its run, the page's or the one 'auto' makes, is
  // refused before its code is fetched, and only that code starts the worker.
  benchmark: {
    families: ['benchmark'],
    workers: ['sdk-browser/src/modules/benchmark/benchmarkWorker.js'],
    resources: [],
  },
  // A world whose guides are off asks neither: no guide is drawn nor picked, and no transform
  // control's body is made; its part `transform` off, the controls' family alone is never asked.
  guides: { families: ['guides', 'transformControls'], workers: [], resources: [] },
  // A world whose path tracing is off asks it not: its views are lit as without the tracer, its
  // row's wanted reading the module's word alone.
  pathTracing: { families: ['pathTracing'], workers: [], resources: [] },
  // A world asks them only through a ragdoll's fit, refused while its compiler is off; the host
  // worker is started by the family alone, the threads' by the host, the WebAssembly fetched by
  // the family alone. `prepareInBrowser` and `listNodesInBrowser` name no world and ask them
  // whatever a world says: they are the module's whole work, which a project that switches it off
  // does not ask — where the animation's makers make what its worlds' module governs —, and they
  // reject with `FAMILY_LOAD_FAILED` where a host left them out. The ragdolls' family, no module's,
  // reaches the compiler's chunk through the code families alone: the physics owns none of it.
  compiler: {
    families: ['browserCompiler'],
    workers: [
      'sdk-browser/src/compiler/compilerHostWorker.js',
      'sdk-browser/src/compiler/compilerThreadWorker.js',
    ],
    resources: ['sdk-browser/src/compiler/trillion3d-compiler.wasm'],
  },
  // A world whose volumes are off, or whose sessions hold none, asks it not: their row wants no
  // image, and their file's reader reads nothing.
  volumes: { families: ['volumes'], workers: [], resources: [] },
  // A world whose decals are off, or whose sessions' scenes hold none in a lit view, asks it not:
  // their row wants no image.
  decals: { families: ['decals'], workers: [], resources: [] },
  // A world whose tyre marks are off asks it not, nor one whose vehicles laid no mark: their row
  // wants no image.
  marks: { families: ['marks'], workers: [], resources: [] },
  // The vehicle sounds have no file of their own: their voicing rides with the physics, which
  // runs it after each tick, and their loops are drawn by it, from no file.
  vehicleSounds: { families: [], workers: [], resources: [] },
  // A world whose subsurface scattering is off asks it not, nor one whose surfaces carry no
  // subsurface model or whose settings leave the pass off: its row wants no image.
  subsurface: { families: ['subsurface'], workers: [], resources: [] },
  // A world whose sampled lighting is off asks it not: its row wants no image, its lights walked
  // by the lit passes.
  sampledLights: { families: ['sampledLights'], workers: [], resources: [] },
  // A world whose deformation is off asks it not: its sessions are prepared, and its sources join,
  // at rest, nothing of the stage asked; a turn on asks it only where a session's models deform.
  deformation: { families: ['deformation'], workers: [], resources: [] },
  // A world whose water is off asks it not, nor one whose scene holds no water surface: its row
  // wants no image. Whether a view shows its water move is the `waterSight` family's, no module's:
  // a sheet of any material on the waves asks it too.
  water: { families: ['water'], workers: [], resources: [] },
  // A world whose ambient occlusion is off asks it not, nor one whose settings, bounce and views
  // draw none: its row wants no image, the lighting applying none.
  ambientOcclusion: { families: ['ambientOcclusion'], workers: [], resources: [] },
  // A world whose hair is off asks it not, nor one whose scene carries no strands or whose
  // `hairStrands` setting is off: its row wants no image, the strands' file never read.
  hair: { families: ['hair'], workers: [], resources: [] },
  // A world whose fog is off asks it not, nor one whose scene's fog builds no volume and holds no
  // fog sphere: its row wants no image, the height fog's analytic law drawn by the renderer.
  fog: { families: ['fog'], workers: [], resources: [] },
  // A world whose translucent light volume is off asks it not, nor one whose scene holds no blended
  // surface lit from it or whose `translucentLightVolume` setting is off: its row wants no image and no
  // joining layer fetches it, the surfaces lit from it reading black.
  translucentLightVolume: { families: ['translucentLightVolume'], workers: [], resources: [] },
  // A world whose cube captures are off asks them not, nor one whose scene holds no capture
  // or whose `cubeCaptures` setting is off: their row wants no image, the lighting reading
  // none.
  cubeCaptures: { families: ['cubeCaptures'], workers: [], resources: [] },
  // A world whose planar reflections are off asks them not, nor one whose scene holds none: their
  // row wants no image, no mirrored view drawn.
  planarReflections: { families: ['planarReflections'], workers: [], resources: [] },
  // None: the frame fills their atlas inside the renderer, and the cache's profile files are no
  // build's; the IES reader (the `lightProfile` family) is fetched by the page's `loader.lightProfile`,
  // which names no world, whatever a world says.
  lightProfiles: { families: [], workers: [], resources: [] },
  // None: the frame draws their atlas inside the renderer, whose chunk holds their code.
  lightPatterns: { families: [], workers: [], resources: [] },
  // A world whose automatic exposure is off asks it not, nor one whose scene's exposure is a number
  // or whose `exposureMethod` is manual: its row wants no image, the exposure held by the renderer.
  autoExposure: { families: ['autoExposure'], workers: [], resources: [] },
  // None: the frame draws their atlas inside the lights' step of the renderer, whose chunk holds
  // their code; the pictures are the page's own images, registered as they are.
  rectLightPictures: { families: [], workers: [], resources: [] },
  // A world whose displacement is off asks it not, nor one whose scene displaces nothing or whose
  // `tessellation` setting is off: its row wants no image, the displaced surfaces drawn flat.
  displacement: { families: ['displacement'], workers: [], resources: [] },
  // None: every textured scene's first image streams through the renderer, whose chunk holds the
  // streaming's code; the cooked levels and tails are the scene's own files, asked by the pages
  // whatever the module says of a later tile.
  virtualTextures: { families: [], workers: [], resources: [] },
  // None: the frame reads the lightmap inside the renderer, whose chunk holds its code, and the
  // cache's lightmap file is no build's.
  bakedLight: { families: [], workers: [], resources: [] },
  // A world whose foliage is off asks it not: a surface read is refused before it is fetched. The
  // copies of models' instances are the `modelCopies` family's, no module's.
  foliage: { families: ['modelSurface'], workers: [], resources: [] },
  // A world whose instruments are off asks it not: the debug views' row wants no image, whatever
  // the diagnostic mode and the debug settings say.
  instruments: { families: ['debugViews'], workers: [], resources: [] },
  // An export of a world's scene whose module is off is refused before its writer is fetched.
  gltfExport: { families: ['gltfExport'], workers: [], resources: [] },
  // A world whose avatar module is off asks it not: its controls of the character or an avatar make no
  // controller and wait for none, and a session opening loads it with no scene.
  avatar: { families: ['avatar'], workers: [], resources: [] },
  // A world whose partition module is off refuses `world.partition()` before its family is asked;
  // the streaming of its partitioned scenes is the engine's, whatever the module says.
  worldGrid: { families: ['partition'], workers: [], resources: [] },
  // A world whose sorted translucency is off asks it not, nor one whose blend programs hold no stage
  // that collects the layers a pixel sorts (`sortedTranslucentPixels` off, its default, or a device that
  // cannot bind it): its row wants no image, the layers blended in drawing order.
  sortedTranslucency: { families: ['sortedTranslucency'], workers: [], resources: [] },
  // A world whose traced reflections are off asks them not: their row wants no image, the
  // settings resolved as `reflectionQuality: 'off'`, the see-through surfaces drawn by the raster.
  reflections: { families: ['reflections'], workers: [], resources: [] },
  // A world whose bounce is off asks it not, nor one whose host switched the bounce off where the
  // reservoirs gather no pixel: its row wants no image, the pixels read the sky light's irradiance.
  bounce: { families: ['bounce'], workers: [], resources: [] },
  // A world whose shadows are off asks them not, nor one whose lights take none
  // (`shadowQuality: 0`): their row wants no image, no light takes a shadow.
  shadows: { families: ['shadows'], workers: [], resources: [] },
} as const satisfies Readonly<Record<EngineModuleName, ModuleFiles>>

/** An output file of a build, as an esbuild metafile lists it (`metafile.outputs[file]`): the
 *  files it imports, static and dynamic, by the same names as the outputs' keys. */
export interface BuiltFile {
  readonly imports: readonly {
    readonly path: string
    readonly kind: string
    readonly external?: boolean
  }[]
}

/** The files a page asks first: those any world asks (`always`), and those each module asks
 *  (`modules`), by the build's output names. */
export interface FileRoots {
  readonly always: readonly string[]
  readonly modules: Readonly<Partial<Record<EngineModuleName, readonly string[]>>>
}

/** How a build names what a module declares: the output files of a family (its chunk; none where
 *  the build folded it into another), of a worker's entry and of a resource. */
export interface BuildNames {
  family(family: Family): readonly string[]
  worker(worker: string): readonly string[]
  resource(resource: string): readonly string[]
}

/** The roots of a build whose page's entry is the output `entry`, named by `names`: always asked,
 *  the entry and every family and worker no module declares; each module's, its families, workers
 *  and resources (`MODULE_FILES`). */
export function moduleRoots(entry: string, names: BuildNames): FileRoots {
  // Each row read as the shape every row has.
  const rows = Object.entries(MODULE_FILES as Readonly<Record<EngineModuleName, ModuleFiles>>)
  const ownedFamilies = new Set(rows.flatMap(([, { families }]) => families))
  const ownedWorkers = new Set(rows.flatMap(([, { workers }]) => workers))
  return {
    always: [
      entry,
      ...(Object.keys(FAMILY_MODULES) as Family[])
        .filter((family) => !ownedFamilies.has(family))
        .flatMap((family) => names.family(family)),
      ...WORKERS.filter((worker) => !ownedWorkers.has(worker)).flatMap((worker) =>
        names.worker(worker),
      ),
    ],
    modules: Object.fromEntries(
      rows.map(([module, { families, workers, resources }]) => [
        module,
        [
          ...families.flatMap((family) => names.family(family)),
          ...workers.flatMap((worker) => names.worker(worker)),
          ...resources.flatMap((resource) => names.resource(resource)),
        ],
      ]),
    ),
  }
}

/**
 * The files of a build that only modules ask: for every file the roots any world asks
 * (`roots.always`) do not reach, the modules whose roots reach it, sorted, by file in order. A
 * file reaches the files it imports statically, and those it imports dynamically but a root — a
 * family, a worker or a resource is asked by its own module's code alone, and counts for its
 * owner only; an external import is no file of the build. A root absent from `outputs` (a
 * resource, a worker built apart) reaches itself alone.
 *
 * A host leaves a file out exactly when every module listed for it is off: a chunk two modules
 * share alone lists both, and stays while either runs. A module runs while a module that runs
 * requires it, whatever a source says of it (`ModuleDescriptor.requires`), so a caller counts it
 * on then. A source map (`<file>.map`) is no root and lists nowhere: it goes with its file, left
 * out when the file is.
 */
export function filesOfModules(
  outputs: Readonly<Record<string, BuiltFile>>,
  roots: FileRoots,
): Record<string, EngineModuleName[]> {
  const modules = Object.entries(roots.modules) as [EngineModuleName, readonly string[]][]
  const rooted = new Set([...roots.always, ...modules.flatMap(([, starts]) => starts)])
  const reach = (starts: readonly string[]) => {
    const reached = new Set<string>()
    const next = [...starts]
    for (let file = next.pop(); file !== undefined; file = next.pop()) {
      if (reached.has(file)) continue
      reached.add(file)
      for (const { path, kind, external } of outputs[file]?.imports ?? [])
        if (!external && !(kind === 'dynamic-import' && rooted.has(path))) next.push(path)
    }
    return reached
  }
  const always = reach(roots.always)
  const owners = new Map<string, EngineModuleName[]>()
  for (const [module, starts] of modules)
    for (const file of reach(starts))
      if (!always.has(file)) owners.set(file, [...(owners.get(file) ?? []), module])
  return Object.fromEntries(
    [...owners.keys()].sort().map((file) => [file, owners.get(file)!.sort()]),
  )
}
