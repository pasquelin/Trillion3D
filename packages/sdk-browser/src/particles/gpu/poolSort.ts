// The sorted pools' order of an image (`ParticleBirth.sort`, `depthSortWgsl.ts`), as Niagara sorts
// a translucent GPU emitter each frame (`FNiagaraGPUSortInfo`): after the image's steps, each sorted
// pool that draws folds its live window's key range, then the engine's pool sort lists its live
// slots, the farthest first, where the draw reads them. One sort program a key, each made at the
// first pool of it; a pool's list and the sort's words made the first time it is sorted.
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { createPoolSortKit, poolSortBytes } from '../../gpu/sort/sortKit.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { cameraForward } from '../../camera/forward.ts'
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
import type { SteppedPools } from './stepEncode.ts'

type Kit = ReturnType<typeof createPoolSortKit<'sortRange'>>

/** The pool sort's dispatches; a sort by key takes its range's before them. */
const SORT_DISPATCHES = 6

const turned = new Float64Array(3)

/** `(x, y, z)` in `pool`'s frame: a local-space pool's turned back by its turn, a world-space
 *  pool's as it is. */
function framed(pool: ParticlePool, x: number, y: number, z: number) {
  if (pool.space === 'local') return turnedBack(turned, pool.orientation, x, y, z)
  turned[0] = x
  turned[1] = y
  turned[2] = z
  return turned
}

/** Writes the sort's words of `pool` (`SORT_STEP`) at word `base` of `floats` and `uints`: the eye
 *  `eye` and the view's `forward` in the pool's frame — a world-space pool's from its anchor, a
 *  local-space pool's turned into its place and turn now —, its capacity, and its ring's `cursor`. */
function writeSortWords(
  target: { floats: Float32Array; uints: Uint32Array },
  base: number,
  pool: ParticlePool,
  eye: Float64Array,
  forward: Float64Array,
  cursor: number,
) {
  const local = pool.space === 'local',
    o = local ? pool.origin : pool.anchor,
    at = SORT_STEP.at
  target.floats.set(framed(pool, eye[0] - o[0], eye[1] - o[1], eye[2] - o[2]), base + at.eye)
  target.floats.set(framed(pool, forward[0], forward[1], forward[2]), base + at.forward)
  target.uints[base + at.capacity] = pool.capacity
  target.uints[base + at.cursor] = cursor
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

/** `kept`'s sort group on `kit`'s layout over the step slots `slots`, made again when they grew. */
function sortGroup(device: GPUDevice, slots: StepSlots, kept: PoolState, kit: Kit) {
  if (kept.sortGroup && kept.sortGroupAt === slots.generation) return kept.sortGroup
  kept.sortGroupAt = slots.generation
  return (kept.sortGroup = device.createBindGroup({
    label: `${PARTICLES_PASS} sort`,
    layout: kit.layout,
    entries: sequentialEntries([
      { buffer: kept.state },
      { buffer: kept.sortWords! },
      { buffer: kept.sortList! },
      { buffer: slots.buffer!, size: SORT_STEP.words * 4 },
    ]),
  }))
}

/** The sorts an image lists, kept from image to image: each pool's state, kit, words' slot and
 *  capacity, and whether it sorts by key — its range folded first —, not by birth. */
const sortList = () => ({
  states: [] as PoolState[],
  kits: [] as Kit[],
  slots: [] as number[],
  capacities: [] as number[],
  ranged: [] as boolean[],
})

/**
 * The image's sorts on `device`, their words a slot each of the step slots `slots`: `begin` takes the
 * image's view, `take` lists a sorted pool or a ribbon that draws — its words in the next slot of
 * `stepped` — once its key's program has compiled, and `encode` runs every listed pool's sort in the
 * image's pass, after its steps: by key, the range over its window — the dispatch its last `bound`
 * wrote — first; then the pool sort over its capacity, the most its window spans. An image without a
 * view sorts nothing.
 */
export function createPoolSorts(device: GPUDevice, slots: StepSlots) {
  const kits = new Map<SortKey, Kit>(),
    listed = sortList()
  const eye = new Float64Array(3),
    forward = new Float64Array(3)
  let seeing = false
  return {
    /** Starts the image's list, its view the eye `seen.eye` and the camera's `seen.world`. */
    begin(seen?: { eye: ArrayLike<number>; world?: ArrayLike<number> }) {
      const { states, kits: used, slots: at, capacities, ranged } = listed
      states.length = used.length = at.length = capacities.length = ranged.length = 0
      seeing = !!seen?.world
      if (!seen?.world) return
      eye.set(seen.eye)
      cameraForward(forward, seen.world)
    },
    /** Lists `pool`, its state `kept`, where it draws and its key's program has landed. */
    take(pool: ParticlePool, kept: PoolState, stepped: SteppedPools) {
      // A ribbon's order is its particles' birth, whatever its sort says.
      const key = pool.spawn.ribbon ? 'birth' : pool.spawn.sort
      if (!seeing || pool.refused || !(pool.liveFor > 0)) return
      if (key !== 'viewDepth' && key !== 'viewDistance' && key !== 'birth') return
      const kit = kitOf(device, kits, key)
      if (!kit.ready) return
      sortBuffers(device, pool, kept)
      const slot = stepped.slots++
      writeSortWords(slots.reserve(slot), slots.base(slot), pool, eye, forward, kept.ring.cursor)
      stepped.offsets[slot] = slots.offset(slot)
      listed.states.push(kept)
      listed.kits.push(kit)
      listed.slots.push(slot)
      listed.capacities.push(pool.capacity)
      listed.ranged.push(key !== 'birth')
    },
    /** Whether the image sorts a pool. */
    get any() {
      return listed.states.length > 0
    },
    /** The image's sorts in `computing`, each at its slot's offset among `offsets`. Returns the
     *  dispatches encoded. */
    encode(computing: GPUComputePassEncoder, offsets: readonly number[][]) {
      const { states, kits: used, capacities, ranged } = listed
      let dispatches = 0
      for (let at = 0; at < states.length; at++) {
        const kept = states[at],
          kit = used[at]
        computing.setBindGroup(0, sortGroup(device, slots, kept, kit), offsets[listed.slots[at]])
        if (ranged[at]) {
          computing.setPipeline(kit.stage('sortRange'))
          computing.dispatchWorkgroupsIndirect(kept.args, 0)
          dispatches++
        }
        kit.encode(computing, capacities[at])
        dispatches += SORT_DISPATCHES
      }
      return dispatches
    },
  }
}
