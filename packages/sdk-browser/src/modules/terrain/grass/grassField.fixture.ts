// A terrain's grass between frames as its tests drive it: a narrow terrain seen from above its first
// component, one piece of work a frame, the varieties it leaves out heard.
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createFrameBudget } from '../../../geometry/integration/frameBudget.ts'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import type { LoadedModel } from '../../../session/world/models/loadedModel.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass, type GrassVariety } from './grassOptions.ts'
import { createField, fieldFrame } from './grassField.ts'

/** A variety of `model` — a new one of one mesh by default —, 25 copies a 100 m², drawn up to
 *  10 m: 64 copies on a component of 16 m, eight a column. */
export const shortGrass = (
  model: LoadedModel = loadedModel(meshLinks(1)).loaded,
): GrassVariety => ({ model, density: 25, endCullDistance: 10 })

/** Four components of 16 m along x, painted, seen from 1 m above `(8, 8)`: its grass of `varieties`
 *  (`shortGrass` alone by default) at one piece of work a frame — a search or a step —, its clock's
 *  reads counted, a model's instances drawn as `drawn` says, the varieties left out heard in
 *  `leftOut`. */
export function narrow(
  drawn: (copies: ModelInstances) => boolean = () => true,
  varieties: GrassVariety[] = [shortGrass()],
) {
  const { terrain, frame, state } = bareTerrain({
    components: [4, 1],
    grain: 16,
    layers: [{ name: 'grass' }],
  })
  terrain.writeWeights(0, { x: 0, z: 0, width: 65, depth: 17 }, new Array(65 * 17).fill(1))
  frame([8, 1, 8])
  const grass = checkedGrass({ layer: 0, varieties }, terrain.layers)
  const leftOut: [variety: number, reason: string][] = []
  const node = new Group()
  const field = createField(state, grass, 1, node, {
    drawn,
    leftOut: (variety, reason) => void leftOut.push([variety, reason]),
  })
  let reads = 0
  const clock = createFrameBudget(0, { now: () => reads++ })
  /** One frame: the clock opened, then the grass's step in it; whether work is left, and the
   *  clock's reads it made. */
  const step = () => {
    clock.open()
    clock.pause()
    const before = reads,
      left = fieldFrame(field, clock)
    return { left, reads: reads - before }
  }
  /** The first component painted at `weight` alone. */
  const paint = (weight: number) =>
    terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(weight))
  return { terrain, state, node, field, step, frame, paint, leftOut }
}

/** The frames until no work is left, `each` told after each. */
export function settle(step: () => { left: boolean }, each: (frame: number) => void = () => {}) {
  let frames = 0
  while (step().left) each(++frames)
  return frames
}
