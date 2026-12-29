// The hits' table of placements written again for the placements that changed alone (`hitPatch.ts`, #1865): one object that changes
// class rewrites its own entries, and after any run of changes the words on the device are those a table made whole reads.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import {
  cacheOf,
  disposeMade,
  MESH_SEVEN,
  placementsOf,
  root,
} from '../surfaceAtlas/placements.fixture.ts'
import { drawn } from '../surfaceAtlas/rereadEvents.fixture.ts'
import { IMPRINTS, join, worldOf } from '../surfaceAtlas/rereadWorld.fixture.ts'
import type { ImprintRoot } from '../surfaceAtlas/placements.ts'
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { createHitImprints } from './hitImprints.ts'
import { createInstanceWords, HIT_INSTANCES_HEAD } from './hitInstances.ts'

installGpuGlobals()
afterEach(disposeMade)

/** The hits' table over a cache of `imprints`: its words on the device after each image, and how many each image wrote. */
function session(imprints: readonly MeshImprints[]) {
  const { device, writes } = fakeDevice()
  const cache = cacheOf(),
    placements = placementsOf(imprints)
  const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE })
  const layout = { selectionRoots: [] as readonly ImprintRoot[], ranksEpoch: 0 }
  const rt = {
    layout,
    views: {},
    surfaceAtlas: {
      atlases: { light: WORD_LIGHT_FORMAT, physical: {}, factors: buffer },
      tables: { buffer },
      feedback: {},
      placements,
      cache,
    },
  } as unknown as WebgpuPagesRuntime
  const hits = createHitImprints(device)
  return {
    cache,
    placements,
    /** The words an image writes over `roots`, their placements read; the table on the device then. */
    image(roots: readonly ImprintRoot[], epoch = 0) {
      Object.assign(layout, { selectionRoots: roots, ranksEpoch: epoch })
      const before = writes.length
      const { instances } = hits.resources(rt, WORD_LIGHT_FORMAT)
      const { data } = instances as unknown as { data: Uint8Array }
      return {
        written: writes.slice(before).reduce((sum, { data }) => sum + data.length, 0),
        table: new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2),
      }
    },
  }
}

/** What a hit reads of `table`: the placement of each of `ranks` ranks and of each stand-in, and each stand-in's pose. */
function readOf(table: Uint32Array, ranks: number) {
  const NONE = 0xffffffff
  const [ranked, stood] = table
  const at = (from: number, end: number, k: number) => (k < end ? table[from + k] : NONE)
  const standIns = HIT_INSTANCES_HEAD + ranked
  return [
    Array.from({ length: ranks }, (_, rank) => at(HIT_INSTANCES_HEAD, ranked, rank)),
    Array.from({ length: 4 }, (_, k) => at(standIns, stood, k)),
    Array.from({ length: 4 }, (_, k) => at(standIns + stood, stood, k)),
  ]
}

const sync = ({ cache, placements }: ReturnType<typeof session>, roots: ImprintRoot[], epoch = 0) =>
  placements.sync(cache, roots, epoch, () => 1, true, 0)

// Mutant: the whole table written at each version of the placements.
test('one object that changes class writes its own entries of the hits’ table, not the others’', () => {
  const COPIES = 5000
  const held = session([MESH_SEVEN])
  const roots: ImprintRoot[] = Array.from({ length: COPIES }, (_, k) => ({
    ...root(4 * k, false),
    mesh: 7,
  }))
  sync(held, roots)
  assert.ok(held.image(roots).written >= COPIES)
  /** The class move of the object at `rank`: the root it leaves is let go, the same object stands at a rank of its own at the end. */
  const move = (rank: number) => {
    Object.assign(roots[rank], { retired: true })
    rootWritten(rank)
    roots.push({ ...root(4 * rank, false), mesh: 7 })
    rootWritten(roots.length - 1)
    sync(held, roots)
    return held.image(roots)
  }
  // The first rank past the buffer's room has one twice as large made, written whole.
  move(20)
  const { written, table } = move(70)
  assert.ok(written > 0 && written < 100, `${written} words written for one object of ${COPIES}`)
  const [placed] = readOf(table, COPIES + 2)
  assert.deepEqual([placed[20], placed[70]], [0xffffffff, 0xffffffff])
  assert.ok(held.cache.placements.has(placed[COPIES + 1]))
  assert.equal(new Set(placed).size, COPIES + 1, 'every other object keeps its own')
})

test('whatever the roots do, the table on the device reads as one made whole', () => {
  let patched = 0,
    whole = 0
  for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
    const world = worldOf(seed)
    const held = session(IMPRINTS)
    for (let frame = 0; frame < 160; frame++) {
      drawn(world)
      join(world)
      const { list, ranksEpoch, runtimeImprints, channelsRevision } = world
      const channelsOf = (rank: number) => (rank % 3 === world.phase ? 2 : 1)
      held.placements.sync(
        held.cache,
        list,
        ranksEpoch,
        channelsOf,
        runtimeImprints,
        channelsRevision,
      )
      const { table, written } = held.image(list, ranksEpoch)
      const ranks = new Map<object, number>()
      list.forEach((of, rank) => ranks.has(of) || ranks.set(of, rank))
      const words = createInstanceWords()(
        held.cache.placements.keys(),
        held.placements.rootsOf,
        (of) => ranks.get(of),
        list,
      )
      assert.deepEqual(
        readOf(table, list.length),
        readOf(words, list.length),
        `seed ${seed}, frame ${frame}`,
      )
      if (written >= words[0]) whole++
      else if (written) patched++
    }
  }
  assert.ok(patched > 50 && whole > 50, `${patched} images patched, ${whole} made whole`)
})
