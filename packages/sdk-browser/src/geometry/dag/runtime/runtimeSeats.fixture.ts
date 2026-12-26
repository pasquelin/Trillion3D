// A generated world's cut of a few slots, running on the kit's device (`runtimeSeats.ts`), and what the
// same world packed whole draws.
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { viewTexture } from '../../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'
import { recordWordAt } from '../../../gpu/core/recordTexture.fixture.ts'
import { rootOfPacked, UNSEATED } from '../../selection/placements.ts'
import { childBase, CLUSTER_WORDS } from '../layout.ts'
import { residentFlags } from '../layout.fixture.ts'
import { hostStretches } from '../hostStretches.fixture.ts'
import { SLOT_CLUSTERS, slotOfShare } from '../pack/packSlots.ts'
import { drawnBy, packings, residentPages, type Packings } from '../pack/packSlots.fixture.ts'
import { FRAME_TABLE, INFO_SHIFT_WORD, RECORD_SHIFT_WORD, ROOT_WORD } from '../frameTable.ts'
import { kernelUniforms } from '../selection/selectionHelpers.fixture.ts'
import { instanceOf } from '../worlds/worldLinks.ts'
import { CLUSTER_TABLE } from '../cut/cutTables.ts'
import { createGpuDagSelection } from '../selection/selection.ts'

/** Seed `seed`'s world, `scale` times as large (`packings`), running on a cut of `count` slots, and
 *  the same packed whole; `late`, its actors' records come with their cells (`come`). */
export async function seatsOf(seed: number, count: number, scale = 1, late = false) {
  installGpuGlobals()
  const world = packings(seed, count, scale, late),
    { cut, placementsOf } = world
  const gpu = fakeDevice({ ...BACKEND, packed: cut })
  const selection = (await createGpuDagSelection(gpu.device, cut, { roots: hostStretches(cut) }))!
  const seats = selection.seats!,
    flags = residentPages(cut, world)
  /** The records of `cell`'s actor come, its pages resident as the world says. */
  const come = (cell: number) => {
    world.records!.come(cell)
    flags.set(residentPages(cut, world))
  }
  /** The next image's residency: a page reads resident while its placement is seated. */
  const sync = () =>
    selection.updateResidency({
      length: cut.pageCount,
      flag: (page) => Number(seats.seated(rootOfPacked(cut.pageIndex, page)) && flags[page]),
    })
  const dispatch = () => selection.dispatch(kernelUniforms(cut, world.roots, world.s.camera, 1e-2))
  const bits = () =>
    new Uint32Array(cut.coldWords.buffer, cut.coldWords.byteOffset, cut.coldWords.length)
  const rule = () => ({
    ready: residentFlags(bits(), cut, 0),
    childReady: residentFlags(bits(), cut, childBase(cut.pageCount)),
  })
  sync()
  const always = world.roots.findIndex(
    (root, w) => root.hlod && instanceOf(root) === 0 && cut.infoShift[w] !== UNSEATED,
  )
  return {
    ...{
      gpu,
      flags,
      come,
      world,
      cut,
      placementsOf,
      cells: [...placementsOf.keys()],
      selection,
      seats,
      sync,
      rule,
    },
    /** The next image cuts: what its tables lack is made beside them from then on. */
    dispatch,
    /** The words that lead placement `w` to its slot, as the device's next cut reads them. */
    shiftsOf(w: number) {
      dispatch()
      const texture = viewTexture(selection.cutTables()!.views.frames),
        at = recordWordAt(FRAME_TABLE, texture, 'Row', w)
      return [RECORD_SHIFT_WORD, INFO_SHIFT_WORD, ROOT_WORD].map((k) => texture.words![at + k])
    },
    drawn: () => drawnBy(cut, world, rule),
    /** The first actor always loaded of the first instance, if the world has one. */
    always: always < 0 ? undefined : always,
    slotOf: (cell: number) => {
      const w = placementsOf.get(cell)![0]
      return slotOfShare(cut.slots, cut.shares.indexOf(w))
    },
    /** The device's clusters words are the host's, record for record. */
    sent() {
      const texture = viewTexture(selection.cutTables()!.clusters)
      const host = new Uint32Array(
        cut.clusters.buffer,
        cut.clusters.byteOffset,
        cut.clusters.length,
      )
      for (const { recordBase, count } of cut.slots!.blocks)
        for (let n = recordBase; n < recordBase + count * SLOT_CLUSTERS; n++) {
          const at = recordWordAt(CLUSTER_TABLE, texture, 'Cluster', n)
          for (let k = 0; k < CLUSTER_WORDS; k++)
            if (texture.words![at + k] !== host[n * CLUSTER_WORDS + k]) return false
        }
      return true
    },
  }
}

/** What the world packed whole draws, the actors of the cells not among `sat` left out. */
export function wholeDrawn(world: Packings, sat: readonly number[]) {
  const { whole, placementsOf } = world
  for (const [cell, ws] of placementsOf)
    for (const w of ws) whole.rootNodes[w] = sat.includes(cell) ? whole.rootBases[w] : NO_INDEX
  return drawnBy(whole, world)
}

/** The first seed from `from` on whose world has `cells` cells of an actor at least. */
export function seedOf(cells: number, from = 1) {
  for (let seed = from; ; seed++) if (packings(seed, 1).placementsOf.size >= cells) return seed
}
