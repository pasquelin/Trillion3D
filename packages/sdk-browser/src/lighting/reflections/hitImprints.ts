import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'
import { atlasFormats } from '../surfaceAtlas/layout.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { createInstanceWords, instanceWordCount } from './hitInstances.ts'
import type { SurfaceHitResources } from '../surfaceAtlas/hitWgsl.ts'
import { cacheRootsOf } from '../surfaceAtlas/placements.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'

/**
 * WHAT THE RAYS' HITS READ OF THE SURFACE ATLAS (`../surfaceAtlas/hitWgsl.ts`), as the resources a pass binds
 * (`SurfaceHitResources`): the cache's tables and the layers of its atlas a hit reads, the feedback buffer its reads write
 * (`../surfaceAtlas/feedbackBuffer.ts`), the global field's object grid, and the table from an object of the grid to
 * its placement in the cache (`hitInstances.ts`), rewritten when the roots the cache follows or the cache's
 * placements changed.
 *
 * Where the cache is not made — a session with no imprints, the image before the first the cache was asked for —
 * every one but the table is a stand-in: tables whose header holds nothing, so a hit finds no mesh imprints, and the field answers the
 * ray. The table then names no placement, and still the root each HLOD cell's stand-in moves by (`scHitPose`). A compressed atlas changes only the layers no hit reads. The final light is stored in the format the atlases' light is (`lightAtlasFormat`):
 * the stand-in of a format is a texel of it, as the cache's own.
 */

const WORD = 4

/** A hit's resources, written in place each image. */
type HitRecord = { -readonly [K in keyof SurfaceHitResources]: SurfaceHitResources[K] }

/** The stand-ins of a device: zero tables, a texel of each layer a hit reads (the final light's of the format asked), empty feedback and grid; all given back at its `dispose`. */
function createStandIns(device: GPUDevice) {
  const owned: { destroy(): void }[] = []
  const buffer = (label: string, bytes: number) => {
    const made = standInBuffer(
      device,
      `Trillion3D reflection hit, no ${label}`,
      bytes,
      GPUBufferUsage.STORAGE,
    )
    owned.push(made)
    return made
  }
  const view = (layer: string, format: GPUTextureFormat) => {
    const texture = standInTexture(device, `Trillion3D reflection hit, no ${layer}`, format)
    owned.push(texture)
    return texture.createView()
  }
  const shared = {
    tables: buffer('tables', 64 * WORD),
    depth: view('depth', atlasFormats(false, WORD_LIGHT_FORMAT).depth),
    albedo: view('albedo', atlasFormats(false, WORD_LIGHT_FORMAT).albedo),
    normal: view('normal', atlasFormats(false, WORD_LIGHT_FORMAT).normal),
    emissive: view('emissive', atlasFormats(false, WORD_LIGHT_FORMAT).emissive),
    indirect: view('indirect', atlasFormats(false, WORD_LIGHT_FORMAT).indirect),
    frames: view('frames', atlasFormats(false, WORD_LIGHT_FORMAT).frames),
    factors: buffer('factors', 64 * WORD),
    feedback: buffer('feedback', 64 * WORD),
    grid: buffer('grid', 16),
  }
  const ofLight = new Map<LightAtlasFormat, HitRecord>()
  return {
    shared,
    /** The stand-ins whose final light is a texel of `light`, beside the table `instances`. */
    resources(light: LightAtlasFormat, instances: GPUBuffer): SurfaceHitResources {
      let held = ofLight.get(light)
      if (!held)
        ofLight.set(
          light,
          (held = {
            ...shared,
            instances,
            final: view('final', light),
            direct: view('direct', light),
          }),
        )
      held.instances = instances
      return held
    },
    dispose() {
      for (const resource of owned) resource.destroy()
    },
  }
}

/** What the placements' table keeps between images. */
interface InstanceTable {
  buffer: GPUBuffer
  /** The words held on the GPU. */
  uploaded: Uint32Array<ArrayBuffer>
}

/** The surface atlas of `rt` where it is made and its tables written — what a hit can read —, else none. */
export function readableCache(rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas'>) {
  const state = rt.surfaceAtlas
  return state?.atlases && state.tables.buffer ? state : undefined
}

/** The instance of each root of the list last ranked (`rank`), and whether a list is that one. */
function createRootRanks() {
  // The list held weakly: the stand-ins' table is the device's, and outlives the session whose list it read.
  let rankedRoots: WeakRef<readonly TrackedRoot[]> | undefined
  let rankedCount = 0
  let rankedIndex = 0
  const ranks = new Map<TrackedRoot, number>()
  /** Whether `roots` is the list last ranked, its ranks naming the roots they did (`index`, the layout's `ranksEpoch`,
   *  which a compaction of the ranks moves). */
  const ranked = (roots: readonly TrackedRoot[], index: number) =>
    roots === rankedRoots?.deref() && roots.length === rankedCount && index === rankedIndex
  return {
    ranked,
    rankOf: (root: TrackedRoot) => ranks.get(root),
    /** The instance of each root of `roots`, read again only when the list changed; with no placement to tell (`placed` false,
     *  the same at each call of a table), none is kept. */
    rank(roots: readonly TrackedRoot[], index: number, placed: boolean) {
      if (ranked(roots, index)) return
      rankedRoots = new WeakRef(roots)
      rankedCount = roots.length
      rankedIndex = index
      ranks.clear()
      if (placed) roots.forEach((root, at) => void (ranks.has(root) || ranks.set(root, at)))
    },
  }
}

/** The placements of a session whose cache holds none a hit can read: the table then says the stand-ins' poses alone. */
const NO_PLACEMENTS = { version: 0, rootsOf: (): readonly TrackedRoot[] => [] }

/** The table from the grid's objects to the cache's placements (`hitInstances.ts`) on `device`: of a cache at each image, or of
 *  none at each. */
function createInstanceTable(device: GPUDevice) {
  let table: InstanceTable | undefined
  /** The placements the table was last written of, and their version then. */
  let read: { placements: object; version: number } | undefined
  const ranks = createRootRanks()
  /** What the table's words are made in, freed with the table's maker. */
  const made = createInstanceWords()

  return {
    /** The buffer of the table of the placements of `rt`'s cache `state` — none where no hit can read it: a hit on an HLOD
     *  cell's stand-in still moves by its root's poses (`scHitPose`), which need no atlas —, written where it changed. */
    update(rt: WebgpuPagesRuntime, state: WebgpuPagesRuntime['surfaceAtlas']) {
      const roots = cacheRootsOf(rt),
        index = rt.layout.ranksEpoch,
        placements = state?.placements ?? NO_PLACEMENTS
      // Each frame asks; the words change only with the placements held and the roots they stand for.
      const same = ranks.ranked(roots, index)
      if (table && same && read?.placements === placements && read.version === placements.version)
        return table.buffer
      read = { placements, version: placements.version }
      ranks.rank(roots, index, !!state)
      const words = made(
        state?.cache.placements.keys() ?? [],
        placements.rootsOf,
        ranks.rankOf,
        roots,
      )
      const count = instanceWordCount(words)
      if (table && sameValues(table.uploaded, words.subarray(0, count))) return table.buffer
      const held = table
      const buffer = sizedBuffer(
        device,
        held?.buffer,
        Math.max(16, count * WORD),
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        'Trillion3D reflection hit instances',
      )
      // A buffer made anew holds nothing yet: the table is written whole.
      const next: InstanceTable =
        held && buffer === held.buffer ? held : { buffer, uploaded: new Uint32Array(0) }
      next.uploaded = words.slice(0, count)
      device.queue.writeBuffer(buffer, 0, next.uploaded)
      table = next
      return buffer
    },
    dispose() {
      table?.buffer.destroy()
      table = undefined
    },
  }
}

/** The reads of the surface atlas the rays' hits make, made once a device. */
export function createHitImprints(device: GPUDevice) {
  let stand: ReturnType<typeof createStandIns> | undefined
  const instances = createInstanceTable(device)
  /** The stand-ins' table, made by the first image that asks it: apart from the cache's, which another caller of the same image,
   *  of another format of the light, may read. */
  let standInstances: ReturnType<typeof createInstanceTable> | undefined
  /** What the image binds where the cache is made: written in place each image. */
  const current = {} as HitRecord
  return {
    /** What the scene stage's hits of the image bind, for the final light stored in `light`: the cache's where it is made in that format, the stand-ins where it is not. */
    resources(rt: WebgpuPagesRuntime, light: LightAtlasFormat): SurfaceHitResources {
      stand ??= createStandIns(device)
      const state = readableCache(rt)
      if (!state || state.atlases!.light !== light)
        return stand.resources(
          light,
          (standInstances ??= createInstanceTable(device)).update(rt, undefined),
        )
      const { physical } = state.atlases!
      // Only the main view writes the cache's feedback (`feedbackBuffer.ts`).
      const main = rt.views.active === rt.views.main
      current.tables = state.tables.buffer!
      current.depth = physical.depth
      current.final = physical.final
      current.albedo = physical.albedo
      current.normal = physical.normal
      current.emissive = physical.emissive
      current.direct = physical.direct
      current.indirect = physical.indirect
      current.frames = physical.frames
      current.factors = state.atlases!.factors
      current.feedback = (main && state.feedback.buffer) || stand.shared.feedback
      current.grid = rt.distanceFields?.scene.field.resources?.objectGrid ?? stand.shared.grid
      current.instances = instances.update(rt, state)
      return current
    },
    dispose() {
      stand?.dispose()
      instances.dispose()
      standInstances?.dispose()
      stand = undefined
      standInstances = undefined
    },
  }
}
