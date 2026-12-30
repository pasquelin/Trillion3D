import { sharedHead } from '../distanceField/joinedRoots.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'
import { atlasFormats } from '../surfaceAtlas/layout.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { createInstanceWords, instanceWordCount, NO_PLACEMENT } from './hitInstances.ts'
import { InstancePatch } from './hitPatch.ts'
import type { SurfaceHitResources } from '../surfaceAtlas/hitWgsl.ts'
import { cacheRootsOf } from '../surfaceAtlas/placements.ts'
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'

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
  /** The words held on the GPU, the first `instanceWordCount` of them. */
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
  /** Whether `roots` is the list last ranked, grown: its first roots stand at the ranks they had. */
  const grown = (roots: readonly TrackedRoot[], index: number) =>
    roots === rankedRoots?.deref() && roots.length > rankedCount && index === rankedIndex
  return {
    ranked,
    grown,
    rankOf: (root: TrackedRoot) => ranks.get(root),
    /** The instance of each root of `roots`, read again only when the list changed; with no placement to tell (`placed` false,
     *  the same at each call of a table), none is kept. */
    rank(roots: readonly TrackedRoot[], index: number, placed: boolean) {
      if (ranked(roots, index)) return
      if (placed && grown(roots, index)) {
        for (let at = rankedCount; at < roots.length; at++)
          if (!ranks.has(roots[at])) ranks.set(roots[at], at)
        rankedCount = roots.length
        return
      }
      // Another list by its stand-ins alone (`joinedRoots.ts`) keeps the ranks of the cut's roots, where any was kept.
      const before = rankedRoots?.deref(),
        head =
          placed && ranks.size && index === rankedIndex
            ? sharedHead(before, rankedCount, roots)
            : -1
      if (head < 0) ranks.clear()
      for (let at = head; at >= 0 && at < rankedCount; at++) ranks.delete(before![at])
      rankedRoots = new WeakRef(roots)
      rankedCount = roots.length
      rankedIndex = index
      if (!placed) return
      const rank = (root: TrackedRoot, at: number) => void (ranks.has(root) || ranks.set(root, at))
      if (head < 0) roots.forEach(rank)
      else for (let at = head; at < roots.length; at++) rank(roots[at], at)
    },
  }
}

/** The placements of a session whose cache holds none a hit can read: the table then says the stand-ins' poses alone. */
const NO_PLACEMENTS = { version: 0, renamed: undefined, rootsOf: (): readonly TrackedRoot[] => [] }

/** `words` of the table uploaded whole, in the buffer of `held` where it has the room, else in one made for them, twice as large. */
function uploadWhole(
  device: GPUDevice,
  held: InstanceTable | undefined,
  words: Uint32Array<ArrayBuffer>,
): InstanceTable {
  const count = instanceWordCount(words)
  const buffer = sizedBuffer(
    device,
    held?.buffer,
    Math.max(16, count * WORD),
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D reflection hit instances',
  )
  device.queue.writeBuffer(buffer, 0, words, 0, count)
  return { buffer, uploaded: words }
}

/** What the table was last written of: the placements, their version then and the writes of `renamed` read. */
interface TableRead {
  placements: object
  version: number
  renamed: number
}

/** The table from the grid's objects to the cache's placements (`hitInstances.ts`) on a device: of a cache at each image, or of
 *  none at each. */
class HitTable {
  readonly #device: GPUDevice
  readonly #ranks = createRootRanks()
  /** What the table's words are made in, freed with the table's maker. */
  readonly #made = createInstanceWords()
  readonly #patch = new InstancePatch()
  #table: InstanceTable | undefined
  #read: TableRead | undefined
  constructor(device: GPUDevice) {
    this.#device = device
  }

  /** The buffer of the table of the placements of `rt`'s cache `state` — none where no hit can read it: a hit on an HLOD
   *  cell's stand-in still moves by its root's poses (`scHitPose`), which need no atlas —, written where it changed. */
  update(rt: WebgpuPagesRuntime, state: WebgpuPagesRuntime['surfaceAtlas']) {
    const roots = cacheRootsOf(rt),
      index = rt.layout.ranksEpoch,
      placements = state?.placements ?? NO_PLACEMENTS,
      read = this.#read
    // Each frame asks; the words change only with the placements held and the roots they stand for.
    const same = this.#ranks.ranked(roots, index)
    if (
      this.#table &&
      same &&
      read?.placements === placements &&
      read.version === placements.version
    )
      return this.#table.buffer
    const stands = same || this.#ranks.grown(roots, index)
    this.#ranks.rank(roots, index, !!state)
    const table =
      (stands && state && this.#patched(state, roots)) || this.#whole(state, placements, roots)
    this.#read = {
      placements,
      version: placements.version,
      renamed: placements.renamed?.revision() ?? 0,
    }
    this.#table = table
    return table.buffer
  }

  /** The table, the placements that changed since it was last written alone written again (`hitPatch.ts`); none where it must be made
   *  whole. Its `roots` are the list ranked, or that list grown by roots of the cut. */
  #patched(
    { cache, placements }: NonNullable<WebgpuPagesRuntime['surfaceAtlas']>,
    roots: readonly TrackedRoot[],
  ) {
    const table = this.#table,
      read = this.#read
    if (!table || read?.placements !== placements || this.#made.several()) return undefined
    const standInsLast = roots.at(-1)?.standIn !== undefined
    if (!placements.renamed || standInsLast !== table.uploaded[1] > 0) return undefined
    const words = this.#patch.patch(
      table.uploaded,
      placements.renamed,
      read.renamed,
      cache.placements.size,
      {
        has: (id) => cache.placements.has(id),
        rootsOf: placements.rootsOf,
        rankOf: this.#ranks.rankOf,
      },
    )
    // Where it stopped half way, some of the words held are written and the buffer's are not: none of them stands.
    if (words) return this.#send(table, words)
    table.uploaded = Uint32Array.of(NO_PLACEMENT, 0)
    return undefined
  }

  /** `table` with the words the patch wrote in `words` on the device. */
  #send(table: InstanceTable, words: Uint32Array<ArrayBuffer>) {
    const { changed } = this.#patch
    const fits = instanceWordCount(words) * WORD <= table.buffer.size
    if (fits) {
      const { count, pairs } = changed.runs()
      for (let run = 0; run < count; run++) {
        const from = pairs[2 * run],
          length = pairs[2 * run + 1] + 1 - from
        this.#device.queue.writeBuffer(table.buffer, from * WORD, words, from, length)
      }
    }
    changed.clear()
    return fits
      ? { buffer: table.buffer, uploaded: words }
      : uploadWhole(this.#device, table, words)
  }

  /** The table made whole, sent where its words are not those held. */
  #whole(
    state: WebgpuPagesRuntime['surfaceAtlas'],
    { rootsOf }: { rootsOf(placement: number): Iterable<TrackedRoot> },
    roots: readonly TrackedRoot[],
  ) {
    const ids = state?.cache.placements.keys() ?? []
    const words = this.#made(ids, rootsOf, this.#ranks.rankOf, roots)
    this.#patch.forget()
    const count = instanceWordCount(words),
      table = this.#table
    if (table && sameRange(table.uploaded, words, count)) return table
    return uploadWhole(this.#device, table, words.slice(0, count))
  }

  dispose() {
    this.#table?.buffer.destroy()
    this.#table = undefined
  }
}

/** The reads of the surface atlas the rays' hits make, made once a device. */
export function createHitImprints(device: GPUDevice) {
  let stand: ReturnType<typeof createStandIns> | undefined
  const instances = new HitTable(device)
  /** The stand-ins' table, made by the first image that asks it: apart from the cache's, which another caller of the same image,
   *  of another format of the light, may read. */
  let standInstances: HitTable | undefined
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
          (standInstances ??= new HitTable(device)).update(rt, undefined),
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
