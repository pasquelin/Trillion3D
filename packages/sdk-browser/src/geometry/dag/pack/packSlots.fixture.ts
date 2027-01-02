// Generated worlds (`worldScenario`) whose HLOD actors lie in the slots of a packing
// (`packSlots.ts`), beside the same worlds packed whole, and what the kernel's oracle draws of each.
import * as G from '../../../scene/host/graph/graph.fixture.ts'
import { drawSourceOf } from '../../selection/drawSource.ts'
import { sourceSurface } from '../../pages/surface.ts'
import { hlodOf } from '../../hlod/worldHlod.fixture.ts'
import { worldSelectionRoots } from '../../hlod/worldRecords.ts'
import { worldScenario } from '../../hlod/worldScenario.fixture.ts'
import { kernelUniforms } from '../selection/selectionHelpers.fixture.ts'
import { evaluateDagSelectionKernel } from '../oracle/oracle.fixture.ts'
import { ruleResidency } from '../readiness.fixture.ts'
import { refitTree } from '../tree/treeRefitRun.fixture.ts'
import type { ActorShape, DagRoot, PackedDag } from '../types.ts'
import { packDagSelection } from './pack.ts'
import { openCapacity } from './packCapacity.ts'
import { SLOT_CLUSTERS, slotsOf, slotted, type SlotRoom } from './packSlots.ts'

const surface = sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))

/** Seed `seed`'s world, its actors packed whole, and in none of `count` slots but those always loaded;
 *  `scale` times the clusters of its actors (`worldScenario`). */
export function packings(seed: number, count: number, scale = 1, late = false) {
  const s = worldScenario(seed, scale),
    { spec, clusters, ...cooked } = s.world,
    dag = hlodOf(spec, { clusters, ...cooked })
  const worn = clusters.reduce((most, { material }) => Math.max(most, material + 1), 1)
  const actors = worldSelectionRoots(dag, new Array(worn).fill(surface), 1, s.pose)
  for (const actor of actors) actor.parked = false
  const roots = [...s.objects, ...(actors as unknown as DagRoot[])],
    chain = { ...dag.chain, instances: s.instances },
    room = openCapacity(roots)
  const pack = (slots?: SlotRoom) => packDagSelection(roots, room, chain, slots)
  /** The placements of each cell's actor that takes slots. */
  const placementsOf = new Map<number, number[]>()
  roots.forEach((root, w) => {
    const { hlod } = root
    if (hlod && slotted(root, chain))
      placementsOf.set(hlod.cell, [...(placementsOf.get(hlod.cell) ?? []), w])
  })
  const whole = pack(),
    records = late ? lateActors(placementsOf, roots) : undefined
  return {
    ...{ s, roots, placementsOf, whole, records },
    cut: pack({ nodes: 3 * SLOT_CLUSTERS, count, ...takers(roots, placementsOf) }),
  }
}

/** The records of the actors that take slots, out of their roots from now on as those of a cell whose
 *  head is not in (`LateActor`), till `come` gives a cell its own; `go` takes them back. Each gives every
 *  root of the cell another list of pages, as the session does (`../../../frame/prepare/lateActors.ts`). */
function lateActors(placementsOf: ReadonlyMap<number, number[]>, roots: readonly DagRoot[]) {
  const held = new Map<number, { own: DagRoot['pages']; made: ActorShape }>()
  const repage = (cell: number, pages: DagRoot['pages']) => {
    for (const w of placementsOf.get(cell)!) Object.assign(roots[w], { pages })
  }
  const blank = (cell: number) => {
    const { own } = held.get(cell)!
    repage(cell, new Array(own.length).fill({ ...own[0], url: '', parentError: null }))
  }
  for (const [cell, placements] of placementsOf) {
    const { pages: own, structure, culling, hlod } = roots[placements[0]],
      late = { nodes: culling!.nodes.length / culling!.stride }
    held.set(cell, { own, made: { structure, culling: culling as ActorShape['culling'] } })
    for (const w of placements)
      Object.assign(roots[w], { structure: undefined, culling: undefined, hlod: { ...hlod, late } })
    blank(cell)
  }
  const lateOf = (cell: number) => roots[placementsOf.get(cell)![0]].hlod!.late!
  return {
    come(cell: number) {
      const { own, made } = held.get(cell)!
      repage(cell, own.slice())
      lateOf(cell).made = made
    },
    go(cell: number) {
      blank(cell)
      lateOf(cell).made = undefined
    },
  }
}

/** The clusters of the actors that take slots, and the most slots a packing takes for them. */
function takers(roots: readonly DagRoot[], placementsOf: ReadonlyMap<number, number[]>) {
  const actors = [...placementsOf.values()].map(([w]) => roots[w])
  return {
    clusters: actors.reduce((sum, { pages }) => sum + pages.length, 0),
    most: 2 * actors.reduce((sum, root) => sum + slotsOf(root), 0),
  }
}

export type Packings = ReturnType<typeof packings>

/** Whether each packed page of `cut` is resident, as the world says. */
export function residentPages(cut: PackedDag, { s, roots }: Packings) {
  const flags = new Uint8Array(cut.pageCount)
  roots.forEach(({ pages }, w) =>
    pages.forEach(({ url }, rank) => {
      flags[cut.cutLinks[w].pageBase + rank] = Number(!!url && s.resident(url))
    }),
  )
  return flags
}

/** The packed pages the oracle draws of `cut`, the world's words as the scenario has them; `rule`,
 *  the residency its records read (`ruleResidency`). */
export function drawnBy(
  cut: PackedDag,
  world: Packings,
  rule = () => ruleResidency(cut, residentPages(cut, world)),
) {
  const { s, roots } = world
  const cold = new Uint32Array(cut.coldWords.buffer)
  cut.world!.states.set(s.states)
  cold.set(cut.world!.links, cut.world!.linkBase)
  cold.set(cut.world!.states, cut.world!.stateBase)
  if (cut.placementTree) refitTree(cut)
  const uniforms = kernelUniforms(cut, roots, s.camera, 1e-2)
  const drawn = evaluateDagSelectionKernel(cut, uniforms, [], rule())
  return [...drawn.drawablePageIds!].sort((a, b) => a - b)
}
