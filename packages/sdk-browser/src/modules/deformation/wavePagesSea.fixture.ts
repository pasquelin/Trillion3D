// The seas the tests of the pages the waves carry play (`wavePages.ts`): a water surface of a few
// waves, lists of pages on its rest plane, placements drawing them that join and let go, and the
// runtime and the deformation records they stand in — drawn from a seeded random.
import { TAU } from '../../../../math/src/constants.ts'
import type { Random } from '../../../../math/src/sequence/random.ts'
import type { WaveSpec } from '../../../../sdk-core/src/fluids/waves.ts'
import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { createDeformationFrame, type DeformationFrame, type DeformedMesh } from './frame.ts'
import { deformedOf } from './source.ts'
import { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'
import type { SessionDeformation } from './session.ts'

/** A placement of a sea: its pose, its pages and the list they are, its mesh. */
export type Root = ReturnType<typeof unitRoot> & {
  pages: PageRec[]
  list: number
  mesh: DeformedMesh
}
/** A sea: its surface, its page lists, its placements by rank and each rank's record, the runtime
 *  and the records they stand in. */
export type Sea = {
  surface: WaterSurface
  lists: PageRec[][]
  roots: Root[]
  entries: number[]
  rt: WebgpuPagesRuntime
  frame: DeformationFrame
  deformation: SessionDeformation
}

/** `count` waves drawn from `next`, of 1 to 41 metres from crest to crest. */
export const wavesOf = (next: Random, count: number): WaveSpec[] =>
  Array.from({ length: count }, () => {
    const a = next() * TAU
    const [wavelength, amplitude, steepness] = [1 + next() * 40, next(), next()]
    return { direction: [Math.cos(a), Math.sin(a)], wavelength, amplitude, steepness, phase: a }
  })

/** A pose drawn from `next` into `e`: turned about y, scaled and sheared, within a kilometre. */
export function pose(e: Float64Array, next: Random) {
  const a = next() * TAU,
    s = 0.5 + next() * 1.5
  e.set([s * Math.cos(a), next() * 0.2, -s * Math.sin(a), 0, next() * 0.2, 0.5 + next(), 0, 0])
  e.set([s * Math.sin(a), 0, s * Math.cos(a), 0], 8)
  e.set([next() * 2000 - 1000, next() - 0.5, next() * 2000 - 1000, 1], 12)
}

/** `count` pages of a sea, a grid of squares `size` metres a side on its rest plane. */
export function pagesOf(count: number, size: number) {
  const side = Math.ceil(Math.sqrt(count)),
    half = (side * size) / 2
  return Array.from({ length: count }, (_, k) => {
    const x = (k % side) * size - half,
      z = Math.floor(k / side) * size - half
    const rec = { min: [x, -0.2, z], max: [x + size, 0.2, z + size], packedRank: k }
    return rec as unknown as PageRec
  })
}

/** A placement drawn from `next` joins `sea`, behind its roots: its pose, its record, its root. */
export function join(sea: Sea, next: Random) {
  const world = new Matrix4(),
    list = Math.floor(next() * sea.lists.length),
    pages = sea.lists[list],
    mesh: DeformedMesh = { waves: sea.surface }
  pose(world.elements, next)
  sea.entries.push(sea.frame.append([deformedOf(mesh, undefined, world)]))
  sea.roots.push(Object.assign(unitRoot(world, pages[0]), { pages, list, mesh }))
}

/** The placement at `rank` lets go of `sea`: its root and its record out, the ranks compacted. */
export function letGo(sea: Sea, rank: number) {
  sea.roots.splice(rank, 1)
  sea.entries.splice(rank, 1)
  sea.rt.layout.ranksEpoch++
}

/** A sea drawn from `next`: one to six waves, three lists of one to twelve pages of 4 to 44 metres
 *  a side, and `placements` placements joined. */
export function seaOf(next: Random, placements: number) {
  const surface = new WaterSurface({ level: 0, waves: wavesOf(next, 1 + Math.floor(next() * 6)) })
  const lists = [0, 1, 2].map(() => pagesOf(1 + Math.floor(next() * 12), 4 + next() * 40))
  const frame = createDeformationFrame(),
    roots: Root[] = [],
    entries: number[] = []
  const { rt } = deformationRuntime(new Matrix4(), frame, roots)
  const entryOf = (rank: number) => entries[rank] ?? -1
  const deformation = { frame, entryOf } as unknown as SessionDeformation
  const sea: Sea = { surface, lists, roots, entries, rt, frame, deformation }
  for (let p = 0; p < placements; p++) join(sea, next)
  return sea
}
