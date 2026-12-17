/**
 * THE FAR DISTRICT COMPILED IN THE PAGE (`far-district.ts`): where the page hands the model
 * compiler (`prepareInBrowser`), the district made by code is written out as one binary glTF
 * (`scene.exportGlb`), compiled whole with its HLOD and a partition grid of the cells' own 128 m,
 * and loaded from the compiled files as they came back (`scene.load(compiled)`, the world holding
 * them: no server, no request), standing in place of the district made by code, which leaves the
 * scene as the compiled one joins it — the engine keeps the leaving one drawn till the new one
 * draws, never both (docs/sdk/create-a-world/the-world-and-its-loads.md). The compiled world is the district at the load
 * the export read: another load puts the district made by code back, and that load again the
 * compiled one, each change a hand-over of the engine's — the one leaving taken out of the scene in
 * the frame the other joins it, a model taken out keeping its files to be added back. Anything
 * refused on the way — the export's module off, the compile refused or out of memory, a load that
 * fails — leaves the district made by code standing, told once on the console with its code: never
 * a throw. A model loaded whose content the session then refuses is the engine's to tell (its
 * `content-refused` notice) and ends the hand-over by the engine's own rule
 * (docs/sdk/create-a-world/the-world-and-its-loads.md): no page hears of it for one model.
 */
import type { HlodExpert } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'
import type { PartitionGridSettings } from '../../../packages/sdk-core/src/contracts/partitionGridOptions.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { ChartEngine, ChartWorld } from './chart.ts'
import { CELL } from './farDistrictStreet.ts'

/** A merged level's settings: the simple form's (`docs/compiler/hlod/the-two-forms.md`). */
const MERGED = {
  builder: 'merge',
  lodSelection: 'lowest',
  mergeMaterials: true,
  textureSizing: 'drawDistance',
  allowDoubleSided: false,
  maps: { normal: true, roughness: true, metallic: true, specular: true, emissive: true },
} as const

/** Three levels: the cells' objects themselves to 512 m, a merged level to 1 024 m, and a merged
 *  top always loaded, so that the skyline past 2 km never leaves the view from the kerb — the
 *  simple form `{ levels: 3 }` would stream its top within 2 048 m. */
export const FAR_DISTRICT_HLOD: HlodExpert = {
  layers: [
    { name: 'hlod0', builder: 'instanced', parent: 'hlod1', cellSize: 256, loadingRange: 512 },
    { ...MERGED, name: 'hlod1', parent: 'hlod2', cellSize: 512, loadingRange: 1024 },
    { ...MERGED, name: 'hlod2', spatiallyLoaded: false },
  ],
  default: 'hlod0',
}

/** The main grid: the district's own cells, loaded within two of them. */
export const FAR_DISTRICT_GRID: PartitionGridSettings = { cellSize: CELL, loadingRange: 2 * CELL }

/** The source's name among the files the compiler reads. */
const SOURCE = 'far-district.glb'
/** The prefix the published scene writes before an image the source names by a relative path: the
 *  compiler reads the source from its files alone, and a binary glTF's pictures lie in its buffer,
 *  so no address is ever read under it. */
const NO_IMAGE_FILES = './'

/** The code an error carries (`EngineError.code`), else its name. */
const codeOf = (error: unknown) =>
  (error as { code?: unknown })?.code ?? (error instanceof Error ? error.name : 'UNKNOWN')

/** The compiler the page hands. */
type Compile = NonNullable<ChartEngine['prepareInBrowser']>

/** The swap's state: the load laid now and how many times it changed, the compiled world once
 *  loaded and the load its export read. */
interface Swap {
  load: number
  changes: number
  compiledAt: number
  model: Object3D | null
}

/** `root` written out at a load that stood the whole time it was written, and that load: written
 *  again only where the load changed meanwhile — the bytes of a district laid twice belong to
 *  neither —, a lay of the same load keeping what was written. */
async function exported(world: ChartWorld, root: Object3D, swap: Swap) {
  for (;;) {
    const { changes, load } = swap
    const { glb } = await world.scene.exportGlb(root)
    if (swap.changes === changes) return { glb, at: load }
  }
}

/** `root` written out and compiled with `compile`: the compiled folder and the load the export
 *  read. The source lives in this call alone: nothing of it is held once the compile settled. */
async function compiledDistrict(world: ChartWorld, root: Object3D, compile: Compile, swap: Swap) {
  const { glb, at } = await exported(world, root, swap)
  const compiled = await compile(
    { files: new Map([[SOURCE, glb]]), main: SOURCE },
    {
      scope: 'full',
      resourceBaseUrl: NO_IMAGE_FILES,
      hlod: FAR_DISTRICT_HLOD,
      partitionGrid: FAR_DISTRICT_GRID,
    },
  )
  return { compiled, at }
}

/**
 * The swap of the district made by code, `root`, for the district compiled in the page: started at
 * the first load laid where `engine` hands the compiler, else never. Told each load laid (`laid`),
 * it shows the compiled world at the load its export read, the district made by code at any other,
 * one of them in the scene at any time. A failure leaves the district made by code standing, told
 * once on the console with its code.
 */
export function farDistrictCompile(world: ChartWorld, engine: ChartEngine, root: Object3D) {
  const { prepareInBrowser } = engine
  const swap: Swap = { load: NaN, changes: 0, compiledAt: NaN, model: null }
  let started = false
  /** The compiled world where the load is the one its export read, the district made by code
   *  everywhere else: the one leaving taken out of the scene as the other is added, in one call —
   *  the engine's hand-over, which keeps the leaving one drawn till the joining one draws. */
  const show = () => {
    const { model } = swap
    if (!model) return
    const [shown, leaving] = swap.load === swap.compiledAt ? [model, root] : [root, model]
    if (shown.parent !== world.scene) world.scene.add(shown)
    if (leaving.parent === world.scene) world.scene.remove(leaving)
  }
  const run = async (compile: Compile) => {
    try {
      const { compiled, at } = await compiledDistrict(world, root, compile, swap)
      // Shown at once, before the next frame: the engine hands the district over.
      swap.model = await world.scene.load(compiled)
      swap.compiledAt = at
      show()
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      console.warn(
        'far-district: the district compiled in the page is not drawn, the one made by code ' +
          `stands (${String(codeOf(error))}): ${why}`,
      )
    }
  }
  return {
    /** The load laid now: the compile started at the first, where the page hands the compiler. */
    laid(load: number) {
      if (load !== swap.load) swap.changes++
      swap.load = load
      if (!started && prepareInBrowser) {
        started = true
        void run(prepareInBrowser)
      }
      show()
    },
  }
}
