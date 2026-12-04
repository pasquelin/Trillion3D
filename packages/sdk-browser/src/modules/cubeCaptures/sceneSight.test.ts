// What a change of the scene touched, read from the engine's own signals (`sceneSight.ts`): a root's
// box where it stood and where it stands, by the roots' journal (`rootWritten`); the roots wearing a
// surface written (`surfaceWritten`); a light's place grown by its range, by the light store's
// revisions; the whole world for a sun or the sky light (`skyEpoch`). A still scene touches nothing,
// and the first look only takes the scene as it stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { createSceneSight, type SightRoot } from './sceneSight.ts'

/** A root of a metre's cube at `x` on the x axis. */
const root = (x: number): SightRoot => ({
  world: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] },
  localBox: new Float64Array([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
  worldBox: new Float64Array(6),
})

/** A runtime of two roots, at 0 and 10, a light store and the sky's epoch, and its sight looked
 *  at once. */
function sighted() {
  const roots = [root(0), root(10)]
  const rt = {
    layout: { selectionRoots: roots, ranksEpoch: 0 },
    lights: { store: createSceneLightStore() },
    bounce: { skyEpoch: 0 },
  }
  const sight = createSceneSight()
  /** The boxes the next look touched, rounded, or 'all'. */
  const look = () => {
    const t = sight.take(rt)
    return t.all ? 'all' : t.boxes.map((v) => Math.round(v * 10) / 10)
  }
  return { roots, rt, sight, look }
}

test('the first look takes the scene as it stands, a still one touches nothing', () => {
  const { look, sight } = sighted()
  assert.deepEqual(look(), [])
  rootWritten(1)
  assert.deepEqual(look(), [], 'a root written as it was')
  assert.deepEqual(look(), [])
  sight.dispose()
})

test('a root moved, hidden or shown touches where it stood and where it stands', () => {
  const { roots, look, sight } = sighted()
  look()
  roots[1].world.elements[12] = 12
  worldMoved(roots[1], 1)
  assert.deepEqual(look(), [9.5, -0.5, -0.5, 10.5, 0.5, 0.5, 11.5, -0.5, -0.5, 12.5, 0.5, 0.5])
  roots[0].hidden = true
  rootWritten(0)
  assert.deepEqual(look(), [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], 'hidden: where it stood')
  roots[0].hidden = false
  rootWritten()
  assert.deepEqual(look(), [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], 'shown again, by a write of no rank')
  sight.dispose()
})

test('a root added or removed touches its box', () => {
  const { roots, rt, look, sight } = sighted()
  look()
  rt.layout.selectionRoots = [...roots, root(20)]
  assert.deepEqual(look(), [19.5, -0.5, -0.5, 20.5, 0.5, 0.5], 'added')
  rt.layout.selectionRoots = roots.slice(0, 1)
  assert.deepEqual(look(), [9.5, -0.5, -0.5, 10.5, 0.5, 0.5, 19.5, -0.5, -0.5, 20.5, 0.5, 0.5])
  sight.dispose()
})

test('a surface written touches the roots that wear it', () => {
  const { roots, look, sight } = sighted()
  const surface = { version: 0 } as unknown as PageSurface
  roots[1].worn = { surface }
  look()
  surfaceWritten(surface)
  assert.deepEqual(look(), [9.5, -0.5, -0.5, 10.5, 0.5, 0.5])
  assert.deepEqual(look(), [])
  sight.dispose()
})

test('a lamp touches its place grown by its range, a sun and the sky light the whole world', () => {
  const { rt, look, sight } = sighted()
  const { store } = rt.lights
  look()
  store.add({ id: 'lamp', kind: 'point', position: [5, 0, 0], range: 2, color: [1, 1, 1] })
  assert.deepEqual(look(), [3, -2, -2, 7, 2, 2], 'added')
  assert.deepEqual(look(), [], 'still')
  store.set('lamp', { position: [8, 0, 0] })
  assert.deepEqual(look(), [3, -2, -2, 7, 2, 2, 6, -2, -2, 10, 2, 2], 'moved: both places')
  store.remove('lamp')
  assert.deepEqual(look(), [6, -2, -2, 10, 2, 2], 'removed')
  store.add({ id: 'sun', kind: 'directional', direction: [0, -1, 0], color: [1, 1, 1] })
  assert.equal(look(), 'all')
  rt.bounce.skyEpoch++
  assert.equal(look(), 'all', 'the sky light')
  assert.deepEqual(look(), [])
  sight.dispose()
})
