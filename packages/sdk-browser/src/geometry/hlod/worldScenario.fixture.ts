// Generated worlds and what is asked of them, all from one seed: a chain of HLOD cells whose actors
// have sections of any size or rows alone, placed several times, each cell's word and each page's
// residency drawn at random, seen from anywhere. What the actors' law is checked over
// (`worldActors.test.ts`).
import { seeded } from '../../session/world/loading/state.fixture.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'
import { objectPlacements } from '../dag/worlds/worldScene.fixture.ts'
import { lookingAt } from '../selection/dag.fixture.ts'
import { cellWorld, type CellShape } from './cellWorld.fixture.ts'

/** A chain of one to seven leaf cells under parents of up to three of them, up to one top, sections
 *  of `scale` clusters to five times as many. */
function shapeOf(next: () => number, scale: number): CellShape {
  const under = (n: number) => Math.floor(next() * n)
  const parent: number[] = new Array(1 + under(7)).fill(-1)
  for (let from = 0, to = parent.length; to - from > 1 && next() < 0.7;) {
    for (let at = from; at < to; at += 3) {
      for (let cell = at; cell < Math.min(at + 3, to); cell++) parent[cell] = parent.length
      parent.push(-1)
    }
    ;[from, to] = [to, parent.length]
  }
  const sections = parent.map(() =>
    next() < 0.2
      ? []
      : Array.from({ length: 1 + under(4) }, () => (next() < 0.3 ? 0 : scale * (1 + under(5)))),
  )
  return { sections, rows: parent.map(() => (next() < 0.3 ? 1 + under(3) : 0)), parent }
}

/** Seed `seed`'s world, its placements' poses, what each of its cells draws in each of them
 *  (`states`, `CELL_DRAW`), whether page `url` is resident — for every placement: they share it —,
 *  the objects beside it and the view; `scale` times the clusters a section of its actors holds. */
export function worldScenario(seed: number, scale = 1) {
  const next = seeded(seed)
  for (let k = 0; k < 8; k++) next()
  const shape = shapeOf(next, scale),
    world = cellWorld(next() < 0.5, shape),
    cells = shape.sections.length,
    instances = 1 + Math.floor(next() * 3)
  const pose = createPlacementRows(instances)
  for (let k = 0; k < instances; k++) pose.matrices.set(translation(60 * k, 0, -30 * k), 16 * k)
  const states = Uint32Array.from({ length: cells * instances }, () => Math.floor(next() * 4))
  // Every page there in a third of the worlds, else each one more often than not.
  const share = next() < 0.33 ? 1 : 0.6,
    salt = Math.floor(next() * 2 ** 30)
  const resident = (url: string) => {
    let hash = salt
    for (const c of url) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193)
    return share === 1 || ((hash >>> 8) & 0xffff) / 0x10000 < share
  }
  const at = [10 * cells * next(), 2, -30 * next()]
  const camera = lookingAt([at[0], 4 + 10 * next(), 3 + 40 * next() ** 2], at)
  /** Object `u` of instance `k` at `k · cells + u`: a row of its cell's actor where it places some,
   *  else in its cell. */
  const objects = objectPlacements(
    cells,
    Array.from({ length: instances }, (_, k) => 60 * k),
  )
  return { shape, world, cells, instances, pose, states, resident, camera, objects }
}
export type WorldScenario = ReturnType<typeof worldScenario>
