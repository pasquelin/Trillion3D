/**
 * THE FAR DISTRICT COMPILED IN THE PAGE (`far-district.ts`): where the page hands both the model
 * compiler (`prepareInBrowser`) and its answer to the reads of a folder held in memory
 * (`serveFiles`), the district made by code is written out as one binary glTF (`scene.exportGlb`),
 * compiled whole with its HLOD and a partition grid of the cells' own 128 m, loaded as any compiled
 * world by its address (`scene.load`), and, once drawn (`awaitPages`), stands in place of the
 * district made by code, which leaves the scene. The compiled world is the district at the load it
 * was written at: another load puts the district made by code back, and that load again the
 * compiled one. Anything refused on the way — the export's module off, the compile refused or out
 * of memory, a load that fails — leaves the district made by code standing, told once on the
 * console with its code: never a throw, never an empty world.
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

/** The source's name in the folder the compiler reads. */
const SOURCE = 'far-district.glb'

/** The code an error carries (`EngineError.code`), else its name. */
const codeOf = (error: unknown) =>
  (error as { code?: unknown })?.code ?? (error instanceof Error ? error.name : 'UNKNOWN')

/** What the page hands the compile: the compiler, and its answer to a folder held in memory. */
type Handed = Required<Pick<ChartEngine, 'prepareInBrowser' | 'serveFiles'>>

/** The compiled world, once drawn, and the load it was written at. */
interface Swap {
  load: number
  compiledAt: number
  model: Object3D | null
}

/** Writes `root` out, compiles it with what the page hands, loads it and waits till it is drawn:
 *  the compiled world and the load the export read the district at. */
async function compileInPage(
  world: ChartWorld,
  root: Object3D,
  { prepareInBrowser: compile, serveFiles: serve }: Handed,
  swap: Swap,
  loading: (model: Object3D) => void,
) {
  const { glb } = await world.scene.exportGlb(root)
  // The load the export read the district at: the one laid when it was written.
  const at = swap.load
  const files = new Map([[SOURCE, glb]])
  const compiled = await compile(
    { files, main: SOURCE },
    {
      scope: 'full',
      resourceBaseUrl: serve(files),
      hlod: FAR_DISTRICT_HLOD,
      partitionGrid: FAR_DISTRICT_GRID,
    },
  )
  const base = serve(compiled.files)
  const model = await world.scene.load(`${base}native/${compiled.scope}/${compiled.url}`)
  loading(model)
  await world.awaitPages()
  return { model, at }
}

/**
 * The swap of the district made by code, `root`, for the district compiled in the page: started at
 * the first load laid where `engine` hands both the compiler and the folder's answer, else never.
 * Told each load laid (`laid`), it shows the compiled world at the load it was written at, the
 * district made by code at any other. A failure leaves the district made by code standing, told
 * once on the console with its code.
 */
export function farDistrictCompile(world: ChartWorld, engine: ChartEngine, root: Object3D) {
  const { prepareInBrowser, serveFiles } = engine
  const swap: Swap = { load: NaN, compiledAt: NaN, model: null }
  let started = false
  /** The compiled world where the load is the one it was written at, the district made by code
   *  everywhere else. */
  const show = () => {
    if (!swap.model) return
    const compiled = swap.load === swap.compiledAt
    swap.model.visible = compiled
    if (compiled && root.parent === world.scene) world.scene.remove(root)
    if (!compiled && root.parent !== world.scene) world.scene.add(root)
  }
  const run = async (handed: Handed) => {
    let loaded: Object3D | null = null
    try {
      const { model, at } = await compileInPage(world, root, handed, swap, (m) => (loaded = m))
      Object.assign(swap, { model, compiledAt: at })
      show()
    } catch (error) {
      if (loaded) world.scene.remove(loaded)
      if (root.parent !== world.scene) world.scene.add(root)
      const why = error instanceof Error ? error.message : String(error)
      console.warn(
        'far-district: the district compiled in the page is not drawn, the one made by code ' +
          `stands (${String(codeOf(error))}): ${why}`,
      )
    }
  }
  return {
    /** The load laid now: the compile started at the first, where the page hands what it needs. */
    laid(load: number) {
      swap.load = load
      if (!started && prepareInBrowser && serveFiles) {
        started = true
        void run({ prepareInBrowser, serveFiles })
      }
      show()
    },
  }
}
