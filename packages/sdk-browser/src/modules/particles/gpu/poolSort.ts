// The sorted pools' order of an image (`ParticleBirth.sort`, `depthSortWgsl.ts`): after the
// image's steps, each sorted pool that draws folds its live window's key range, then the engine's
// pool sort lists its live slots, the farthest first, where the draw reads them. One sort program
// a key, each made at the first pool of it; a pool's list and the sort's words made the first time
// it is sorted.
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { isSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { createPoolSortKit, poolSortBytes } from '../../../gpu/sort/sortKit.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { cameraForward } from '../../../camera/forward.ts'
import { turnedBack } from '../drawWords.ts'
import {
  depthSortWgsl,
  SORT_STEP,
  SORTED_HEAD,
  SORTED_START,
  type SortKey,
} from './depthSortWgsl.ts'
import type { PoolState } from './poolModules.ts'
import type { StepSlots } from './stepSlots.ts'
import { memberArgsAt } from './arena.ts'

type Kit = ReturnType<typeof createPoolSortKit<'sortRange'>>

/** The pool sort's dispatches; a sort by key takes its range's before them. */
const SORT_DISPATCHES = 6

/** The vector `framed` turns, written by its caller: no number handed to it
 *  (docs/engine/rules-across-files.md, "No garbage in a frame"). */
const turned = new Float64Array(3)

/** `turned` in `pool`'s frame, in place: a local-space pool's turned back by its turn, a
 *  world-space pool's as it is. */
const framed = (pool: ParticlePool) =>
  pool.space === 'local' ? turnedBack(turned, pool.orientation, turned) : turned

/** Writes the sort's words of `pool` (`SORT_STEP`) at word `base` of `floats` and `uints`: the eye
 *  `eye` and the view's `forward` in the pool's frame — a world-space pool's from its anchor, a
 *  local-space pool's turned into its place and turn now —, its capacity, its ring's next slot, and
 *  its member and first slot in its arena. */
function writeSortWords(
  target: { floats: Float32Array; uints: Uint32Array },
  base: number,
  pool: ParticlePool,
  kept: PoolState,
  eye: Float64Array,
  forward: Float64Array,
) {
  const o = pool.space === 'local' ? pool.origin : pool.anchor,
    at = SORT_STEP.at
  for (let c = 0; c < 3; c++) turned[c] = eye[c] - o[c]
  target.floats.set(framed(pool), base + at.eye)
  turned.set(forward)
  target.floats.set(framed(pool), base + at.forward)
  target.uints[base + at.capacity] = pool.capacity
  target.uints[base + at.cursor] = kept.ring.cursor
  target.uints[base + at.member] = kept.member
  target.uints[base + at.base] = kept.slots.start
}

/** `kept`'s list and sort words, made at its first sort: the list's head an empty list's. */
function sortBuffers(device: GPUDevice, pool: ParticlePool, kept: PoolState) {
  if (kept.sortList) return
  kept.sortWords = device.createBuffer({
    label: `${PARTICLES_PASS} sort words`,
    size: poolSortBytes(pool.capacity, pool.capacity),
    usage: GPUBufferUsage.STORAGE,
  })
  const list = device.createBuffer({
    label: `${PARTICLES_PASS} sorted`,
    size: (SORTED_HEAD + pool.capacity) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    mappedAtCreation: true,
  })
  const start = new Uint32Array(list.getMappedRange(0, SORTED_START.length * 4))
  start.set(SORTED_START)
  // A mesh's corners a particle, a disc's four.
  start[0] = kept.vertices
  list.unmap()
  kept.sortList = list
  // The draw's group binds the list: made again at the next draw.
  kept.depth = undefined
}

/** The sort kit of `key` among `kits`, made at its first ask: its program, its six stages and the
 *  range's. */
function kitOf(device: GPUDevice, kits: Map<SortKey, Kit>, key: SortKey) {
  let kit = kits.get(key)
  if (!kit) {
    const label = `${PARTICLES_PASS} sort ${key}`
    kit = createPoolSortKit(device, label, depthSortWgsl(key), SORT_STEP.words * 4, 1, [
      'sortRange',
    ])
    kits.set(key, kit)
  }
  return kit
}

/** The key `pool` is sorted by, none where it sorts by none the sorts run: a ribbon's order is its particles' birth, whatever its
 *  sort says. */
function sortKeyOf(pool: ParticlePool): SortKey | undefined {
  const key = pool.spawn.ribbon ? 'birth' : pool.spawn.sort
  return key === 'viewDepth' || key === 'viewDistance' || key === 'birth' ? key : undefined
}

/** `kept`'s sort group on `kit`'s layout over the step slots `slots` and its arena's state, made
 *  again when either grew. */
function sortGroup(device: GPUDevice, slots: StepSlots, kept: PoolState, kit: Kit) {
  const { generation } = kept.arena
  if (kept.sortGroup && kept.sortGroupAt === slots.generation && kept.sortGroupOn === generation)
    return kept.sortGroup
  kept.sortGroupAt = slots.generation
  kept.sortGroupOn = generation
  return (kept.sortGroup = device.createBindGroup({
    label: `${PARTICLES_PASS} sort`,
    layout: kit.layout,
    entries: sequentialEntries([
      { buffer: kept.arena.state },
      { buffer: kept.sortWords! },
      { buffer: kept.sortList! },
      { buffer: slots.buffer!, size: SORT_STEP.words * 4 },
    ]),
  }))
}

/** The sorts an image lists, kept from image to image, the first `count` its own: each pool, its
 *  state and kit, its words' slot, and whether it sorts by key — its range folded first —, not by
 *  birth. Written in place, never emptied by its length (docs/engine/rules-across-files.md, "No
 *  garbage in a frame"); its pools and states let go at the next image's start. */
type SortList = {
  count: number
  readonly pools: ParticlePool[]
  readonly states: PoolState[]
  readonly kits: Kit[]
  readonly slots: number[]
  readonly ranged: boolean[]
}

const sortList = (): SortList => ({
  count: 0,
  pools: [],
  states: [],
  kits: [],
  slots: [],
  ranged: [],
})

/** Lists `pool`, its state `kept` and its sort's `kit` in `listed`, sorted by key where `ranged`. */
function list(listed: SortList, pool: ParticlePool, kept: PoolState, kit: Kit, ranged: boolean) {
  const at = listed.count++
  listed.pools[at] = pool
  listed.states[at] = kept
  listed.kits[at] = kit
  listed.ranged[at] = ranged
}

/** The sorts of `listed` in `computing` on `device`, each at its slot's offset of `slots`: by key,
 *  the range over its window — the dispatch its last `bound` wrote — first; then the pool sort over
 *  its capacity, the most its window spans. Returns the dispatches encoded. */
function encodeSorts(
  device: GPUDevice,
  slots: StepSlots,
  listed: SortList,
  computing: GPUComputePassEncoder,
) {
  const { pools, states, kits, ranged } = listed
  let dispatches = 0
  for (let at = 0; at < listed.count; at++) {
    const kept = states[at],
      kit = kits[at]
    computing.setBindGroup(0, sortGroup(device, slots, kept, kit), slots.offset(listed.slots[at]))
    if (ranged[at]) {
      computing.setPipeline(kit.stage('sortRange'))
      // Its window's workgroups, as its last bound wrote them.
      computing.dispatchWorkgroupsIndirect(kept.arena.args, memberArgsAt(kept.member))
      dispatches++
    }
    kit.encode(computing, pools[at].capacity)
    dispatches += SORT_DISPATCHES
  }
  return dispatches
}

/**
 * The image's sorts on `device`, their words a slot each of the step slots `slots`: `begin` takes the
 * image's view, `take` lists a sorted pool or a ribbon that draws once its key's program has
 * compiled, `lay` writes the listed sorts' words in the image's next slots — after its steps' —, and
 * `encode` runs their sorts in the image's pass, after its steps (`encodeSorts`). An image without a
 * view sorts nothing.
 */
export function createPoolSorts(device: GPUDevice, slots: StepSlots) {
  const kits = new Map<SortKey, Kit>(),
    listed = sortList()
  const eye = new Float64Array(3),
    forward = new Float64Array(3)
  /** The image's frame gate (`SeenView.gate`), which a key's program swapped in tells as it lands,
   *  while the image has a camera to sort along; none, it sorts nothing. */
  let gate: LandingGate | undefined
  return {
    /** Starts the image's list, the last image's pools and states let go, its view the eye
     *  `seen.eye` and the camera's `seen.world`. */
    begin(seen?: { eye: ArrayLike<number>; world?: ArrayLike<number>; gate: LandingGate }) {
      ;(listed.pools as unknown[]).fill(undefined, 0, listed.count)
      ;(listed.states as unknown[]).fill(undefined, 0, listed.count)
      listed.count = 0
      gate = undefined
      if (!seen?.world) return
      gate = seen.gate
      eye.set(seen.eye)
      cameraForward(forward, seen.world)
    },
    /** The programs of the keys `pools` sort by, known ahead, at a frame's entry (`askParticles`): keyed by the pools the world
     *  holds, never by those alive in view, so prepare asks them as a frame entry does — the session's first image waits for them,
     *  after it they are started, no frame held (`isSwapped`, `gate` told of their landing) — and the image a pool first lives in
     *  finds them made (#1677). */
    ask(pools: readonly ParticlePool[], landing: LandingGate) {
      for (let at = 0; at < pools.length; at++) {
        const key = sortKeyOf(pools[at])
        if (key && !pools[at].refused) isSwapped(kitOf(device, kits, key), landing)
      }
    },
    /** Lists `pool`, its state `kept`, where it draws and its key's program has landed. */
    take(pool: ParticlePool, kept: PoolState) {
      const key = sortKeyOf(pool)
      if (!gate || pool.refused || !(pool.liveFor > 0) || !key) return
      const kit = kitOf(device, kits, key)
      // Swapped in: the pool waits meanwhile, the program's landing draws the image again with it, a page's read waits for it.
      if (!isSwapped(kit, gate)) return
      sortBuffers(device, pool, kept)
      list(listed, pool, kept, kit, key !== 'birth')
    },
    /** Writes each listed sort's words in the next of the image's slots (`stepped.slots`). */
    lay(stepped: { slots: number }) {
      const { pools, states } = listed
      for (let at = 0; at < listed.count; at++) {
        const slot = (listed.slots[at] = stepped.slots++)
        writeSortWords(slots.reserve(slot), slots.base(slot), pools[at], states[at], eye, forward)
      }
    },
    /** Whether the image sorts a pool. */
    get any() {
      return listed.count > 0
    },
    /** The image's sorts in `computing`, after its steps. Returns the dispatches encoded. */
    encode: (computing: GPUComputePassEncoder) => encodeSorts(device, slots, listed, computing),
  }
}
