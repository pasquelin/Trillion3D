import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { castFlagsOf } from './castFlags.ts'
import { MOBILITY_SHADOWLESS } from '../mobilityBits.ts'
import { castsIntoMaps } from '../../../materials/surface/transparentShadow.ts'
import { readShadowSetting } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { ROOT_SECTION, rootWordsLength } from './rowBuffers.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import { noteWords, walkEvery } from './castDiffList.ts'
import { clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'

/**
 * What `mobility.writeRoots` reads of the roots, built once per runtime and kept on its lights
 * (`mobilitySource`): the roots are the layout's own objects for the session
 * (`../../../frame/prepare/layout.ts`), and the buffer is read from the lights when a run is pushed,
 * so no run and no image builds a closure. `device` is the one the call in progress uploads on.
 */
export type RootWordsSource = {
  device: GPUDevice
  push: (first: number, count: number) => void
  /** The placements' count the buffer holds after its sections, as last written. */
  count: number
  /** Whether the primitives that wear an offset or a displacement are cached as still ones
   *  (`shadowCacheMovedVertexPrimitives`), as the last upload read it. */
  cachesWpo: boolean
  /** The reach of the displacement of each primitive's pages, read once an upload whatever its
   *  placements: thousands of them each walked thousands of pages (#1606). */
  displaced: Map<readonly PageRec[], number>
  castFlags: (rank: number) => number
  /** Whether a banked root reads its rest pose: no deformation moves its vertices. */
  rests: (rank: number) => boolean
  disableSq: (rank: number) => number
  /** The reach of the root's deformation (`ClusterRoot.deformReach`), 0 for none. */
  deformReach: (rank: number) => number
  /** Where the root's skin lies this frame and the last (`SessionDeformation.posedBoxOf`). */
  posedBox: (rank: number, out: Float32Array, o: number) => boolean
}

/** The sections the host writes (`ROOT_SECTION`, `rowBuffers.ts`), and the arrays of the mobility
 *  they come from; the instances' state is the GPU's. */
const HOST_SECTIONS = [
  [ROOT_SECTION.word, 'words'],
  [ROOT_SECTION.distance, 'disable'],
  [ROOT_SECTION.reach, 'reach'],
] as const

/** The cast flags of placement `rank` (`castFlagsOf`). One whose pages all blend casts nothing into
 *  the maps — a water, a pane —: it stales none of their pages by moving. It arrives moving when a
 *  surface of it wears an offset or a displacement and the primitives that wear one are not cached. */
function castWordOf(rt: WebgpuPagesRuntime, source: RootWordsSource, rank: number) {
  const root = rt.layout.selectionRoots[rank],
    pages = root?.pages ?? [],
    offsets = rt.vis.rootOffsets.rowOf(rank),
    wpoMoves =
      !source.cachesWpo &&
      (!!offsets?.worn || entryOf(source.displaced, pages, pagesDisplacementReach) > 0)
  return (
    castFlagsOf(root, offsets, source.rests(rank), wpoMoves) |
    (pages.length && !pages.some(castsIntoMaps) ? MOBILITY_SHADOWLESS : 0)
  )
}

function sourceOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const built = rt.lights.mobilitySource
  if (built) {
    built.device = device
    return built
  }
  const { lights, layout } = rt,
    { selectionRoots } = layout
  const source: RootWordsSource = {
    device,
    cachesWpo: false,
    displaced: new Map(),
    count: -1,
    push: (first, count) => {
      const { rootWords, mobility } = lights,
        room = mobility.words.length
      for (const [section, field] of HOST_SECTIONS)
        source.device.queue.writeBuffer(
          rootWords!,
          (section * room + first) * 4,
          mobility[field],
          first,
          count,
        )
      // The posed box's six planes, each a section of its own.
      for (let k = 0; k < 6; k++)
        source.device.queue.writeBuffer(
          rootWords!,
          ((ROOT_SECTION.posedLoX + k) * room + first) * 4,
          mobility.posed,
          k * room + first,
          count,
        )
      // The diff and the state per view walk the placements whose words moved (`castDiffList.ts`).
      noteWords(lights.casts, first, count)
    },
    // A banked root resting under its screen size, or another deformed root the cache no longer holds
    // moving: its record has not moved for the frames a move settles in (`invalidate`, `settle`).
    rests: (rank) => {
      const named = rt.vis.deformation?.tracks.named(rank)
      return named === undefined ? !lights.mobility.moves(rank) : named === -1
    },
    castFlags: (rank) => castWordOf(rt, source, rank),
    disableSq: (rank) => {
      const row = rt.vis.rootOffsets.rowOf(rank)
      return row ? row.disable * row.disable : 0
    },
    deformReach: (rank) => selectionRoots[rank]?.deformReach ?? 0,
    posedBox: (rank, out, o) => !!rt.vis.deformation?.posedBoxOf(rank, out, o),
  }
  lights.mobilitySource = source
  return source
}

/** The buffer of the words of `room` placements and their count (`rootWordsLength`, `rowBuffers.ts`),
 *  copied from run by run at a compaction of the ranks (`casterRanks.ts`). */
const rootWordsBuffer = (device: GPUDevice, room: number) =>
  device.createBuffer({
    label: 'Trillion3D shadow placement words v2',
    size: rootWordsLength(room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  })

/** The count the buffer holds, as it is written. */
const countWord = new Uint32Array(1)

/** Each runtime's reader of a placement's pose by rank, made once: the roots are read live. */
const poseReaders = new WeakMap<WebgpuPagesRuntime, (rank: number) => ArrayLike<number>>()

/**
 * The words of the placements whose mobility or casting changed, on the buffer made at the room the
 * mobility holds (`mobility.ensure`, grown by doubling): whether it moves, whether it casts, casts
 * far, is tested for far shadows, never invalidates its shadows, deforms. Every word goes up with a
 * buffer made anew; later only the words of the placements `touch`ed since, in runs — those a growth
 * appended into the room among them —, and the count when it moved. `wrote`: a word was written, so
 * the diff of the instances' boxes has a change to name, still or not (`castDiff.ts`), which it
 * returns.
 */
export function uploadRootWords(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { lights, layout } = rt,
    { mobility } = lights,
    { selectionRoots } = layout
  let pose = poseReaders.get(rt)
  if (!pose) poseReaders.set(rt, (pose = (rank) => rt.layout.selectionRoots[rank].world.elements))
  mobility.ensure(selectionRoots.length, pose)
  const source = sourceOf(rt, device)
  source.displaced.clear()
  // The option turned: the primitives that wear an offset are made anew, and each arrives as a new one.
  const cachesWpo = readShadowSetting(rt, 'shadowCacheMovedVertexPrimitives')
  if (cachesWpo !== source.cachesWpo) {
    source.cachesWpo = cachesWpo
    mobility.rearrive()
  }
  const room = mobility.words.length,
    size = rootWordsLength(room) * 4
  // A buffer made anew: every word goes up, and every page may cast anew.
  const made = !lights.rootWords || lights.rootWords.size !== size
  if (made) {
    lights.rootWords?.destroy()
    lights.rootWords = rootWordsBuffer(device, room)
    mobility.rewrite()
    // Every word goes up, and the state per view the buffer held is gone: the diff walks every placement.
    walkEvery(lights.casts)
  }
  let wrote = made
  mobility.writeRoots((first, count) => {
    source.push(first, count)
    wrote = true
  }, source)
  if (!made && source.count === mobility.count) return wrote
  // The placements between the count held and the one written read their words, or none, from now on.
  const from = clampLowWins(mobility.count, 0, source.count)
  if (!made) noteWords(lights.casts, from, Math.max(source.count, mobility.count) - from)
  source.count = countWord[0] = mobility.count
  device.queue.writeBuffer(lights.rootWords!, size - 4, countWord)
  return true
}
