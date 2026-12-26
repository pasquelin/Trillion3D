// The world the cell files' swap is proved on (`worldFileSwap.test.ts`, `worldFileEnds.test.ts`):
// the world the gate's proofs cut (`worldScene`), followed, read through the gate's host twin
// (`placementDraws`).
import { worldScene } from './worldScene.fixture.ts'
import { placementDraws, type PackedWorld } from './worldLinks.ts'
import { createLinkFollower } from './worldFollow.ts'

/** The world of `worldScene`, its chain as `shape` leaves it — every HLOD 0 cell a top whose actor,
 *  always loaded, is built, as made —, followed: no placement linked yet, every page resident but
 *  those `away` holds, given up for good those `refused` holds; `merged`, each actor two roots. */
export function followed(shape: (world: PackedWorld) => void = () => {}, merged = false) {
  const s = worldScene(merged)
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  shape(world)
  const follower = createLinkFollower({ packed: s.packed, cold: () => {} })!
  const away = new Set<number>(),
    refused = new Set<number>()
  /** The pages as `away` and `refused` leave them, told to the cut. */
  const reach = () =>
    follower.residency({
      length: s.packed.pageCount,
      flag: (page) => +!away.has(page),
      refused: (page) => +refused.has(page),
    })
  reach()
  /** Per placement of `placements`, whether it draws itself, and whether the actor of `cell`
   *  draws. */
  const drawn = (placements: readonly number[], cell = 0) =>
    placements.map((w) => [placementDraws(world, w), follower.draws(0, cell)])
  /** The placements of the files held under an actor, as they stand (`heldPlacements`). */
  const held = () => {
    const placements: number[] = []
    follower.heldPlacements((w) => placements.push(w))
    return placements
  }
  /** The packed page of the first root of cell `cell`'s actor. */
  const rootOf = (cell: number) =>
    follower.actorBase(cell) + s.world.actors[cell].structure.roots[0]
  return { follower, world, away, refused, reach, drawn, held, rootOf }
}
