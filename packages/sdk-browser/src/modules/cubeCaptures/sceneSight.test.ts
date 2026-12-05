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
import { createSceneSight } from './sceneSight.ts'
import type { SightRoot } from './rootsSight.ts'

/** A root of a metre's cube at `x` on the x axis. */
const root = (x: number): SightRoot & { world: { elements: number[] } } => ({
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
  const look = (exposure?: number) => {
    const t = sight.take(rt, () => exposure ?? 1)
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
  store.add({
    id: 'lamp',
    kind: 'point',
    position: [5, 0, 0],
    range: 2,
    color: [1, 1, 1],
    castsShadow: false,
  })
  assert.deepEqual(look(), [3, -2, -2, 7, 2, 2], 'added')
  assert.deepEqual(look(), [], 'still')
  store.set('lamp', { position: [8, 0, 0] })
  assert.deepEqual(look(), [3, -2, -2, 7, 2, 2, 6, -2, -2, 10, 2, 2], 'moved: both places')
  store.remove('lamp')
  assert.deepEqual(look(), [6, -2, -2, 10, 2, 2], 'removed')
  store.add({
    id: 'sun',
    kind: 'directional',
    direction: [0, -1, 0],
    color: [1, 1, 1],
    castsShadow: false,
  })
  assert.equal(look(), 'all')
  rt.bounce.skyEpoch++
  assert.equal(look(), 'all', 'the sky light')
  assert.deepEqual(look(), [])
  sight.dispose()
})

test('a write at a rank past the list — another session’s — touches nothing', () => {
  const { look, sight } = sighted()
  look()
  rootWritten(7)
  assert.deepEqual(look(), [])
  sight.dispose()
})

test('the store’s light moving with no light changed — the environment, the air — touches the whole world', () => {
  const { rt, look, sight } = sighted()
  look()
  const before = rt.lights.store.transportEpoch
  rt.lights.store.setView('unlit')
  assert.notEqual(rt.lights.store.transportEpoch, before, 'the light moved')
  assert.equal(look(), 'all')
  assert.deepEqual(look(), [])
  sight.dispose()
})

test('a root removed and the ranks compacted touch its box alone', () => {
  const { roots, rt, look, sight } = sighted()
  rt.layout.selectionRoots = [...roots, root(20)]
  look()
  const [a, , c] = rt.layout.selectionRoots
  rt.layout.selectionRoots = [a, c]
  rt.layout.ranksEpoch++
  rootWritten()
  assert.deepEqual(look(), [9.5, -0.5, -0.5, 10.5, 0.5, 0.5])
  sight.dispose()
})

test('a surface written reads only the roots that wear it, not every root', () => {
  const { roots, rt, look, sight } = sighted()
  const worn = { version: 0 } as unknown as PageSurface
  const other = { version: 0 } as unknown as PageSurface
  roots[1].worn = { surface: worn }
  look()
  let read = 0
  rt.layout.selectionRoots = new Proxy(roots, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) read++
      return Reflect.get(target, key, receiver)
    },
  })
  // The same list behind another face: the sight reads it as a whole once.
  look()
  read = 0
  surfaceWritten(other)
  assert.deepEqual(look(), [])
  assert.equal(read, 0, 'no root read for a surface none wears')
  surfaceWritten(worn)
  assert.deepEqual(look(), [9.5, -0.5, -0.5, 10.5, 0.5, 0.5])
  assert.ok(read <= 1, `${read} roots read`)
  sight.dispose()
})

test('the store’s light moving for the whole scene touches the whole world, a lamp changed in the same look too', () => {
  const { rt, look, sight } = sighted()
  const { store } = rt.lights
  store.add({
    id: 'lamp',
    kind: 'point',
    position: [5, 0, 0],
    range: 2,
    color: [1, 1, 1],
    castsShadow: false,
  })
  look()
  store.set('lamp', { position: [6, 0, 0] })
  store.setView('unlit')
  assert.equal(look(), 'all')
  store.set('lamp', { position: [7, 0, 0] })
  assert.notEqual(look(), 'all', 'a lamp alone touches its places')
  sight.dispose()
})

test('an environment change no capture draws — the vignette, the sharpening, the curve — touches nothing', () => {
  const { rt, look, sight } = sighted()
  const { store } = rt.lights
  store.setEnvironment({})
  look()
  store.setEnvironment({ vignette: 0.5, sharpness: 0.5 })
  assert.deepEqual(look(), [])
  store.setEnvironment({ vignette: 0.5, sharpness: 0.5, toneMapping: 'none' })
  assert.deepEqual(look(), [], 'the curve, laid on the image after a capture reads it')
  sight.dispose()
})

test('an exposure changed lights a capture only through the lights that blend it in', () => {
  const { rt, look, sight } = sighted()
  const { store } = rt.lights
  look(1)
  store.setEnvironment({ exposure: 2 })
  assert.deepEqual(
    look(2),
    [],
    'no light blends it in: nothing, the environment’s word moved or not',
  )
  store.add({
    id: 'lamp',
    kind: 'point',
    position: [5, 0, 0],
    range: 2,
    color: [1, 1, 1],
    castsShadow: false,
    inverseExposureBlend: 1,
  })
  assert.deepEqual(look(2), [3, -2, -2, 7, 2, 2], 'the lamp added')
  assert.equal(look(4), 'all', 'the exposure the captures are drawn at moved: the bias, the camera')
  assert.deepEqual(look(4.01), [], 'a drift under the tolerance')
  store.remove('lamp')
  look(4.01)
  assert.deepEqual(look(8), [], 'no light blends it in any more')
  sight.dispose()
})

test('a fog changed, which the captures draw, touches the whole world', () => {
  const { rt, look, sight } = sighted()
  const { store } = rt.lights
  store.setEnvironment({ fog: { color: [0.5, 0.5, 0.5], density: 0.01 } })
  look()
  store.setEnvironment({ fog: { color: [0.5, 0.5, 0.5], density: 0.02 } })
  assert.equal(look(), 'all', 'its density')
  store.setEnvironment({ fog: { color: [0.8, 0.5, 0.5], density: 0.02 } })
  assert.equal(look(), 'all', 'its colour')
  sight.dispose()
})

test('a light whose blend of the exposure is set on or off is counted again; none, the exposure is not read', () => {
  const { rt, sight } = sighted()
  const { store } = rt.lights
  let read = 0
  const at = (exposure: number) => () => (read++, exposure)
  const look = (exposure: number) => {
    const t = sight.take(rt, at(exposure))
    return t.all ? 'all' : t.boxes.length
  }
  store.add({
    id: 'lamp',
    kind: 'point',
    position: [5, 0, 0],
    range: 2,
    color: [1, 1, 1],
    castsShadow: false,
  })
  look(1)
  look(2)
  assert.equal(read, 0, 'no light blends it in: never read')
  store.set('lamp', { inverseExposureBlend: 1 })
  look(2)
  assert.equal(look(4), 'all', 'counted once set on')
  store.set('lamp', { inverseExposureBlend: 0 })
  look(4)
  read = 0
  assert.equal(look(8), 0, 'set off: nothing')
  assert.equal(read, 0, 'and not read')
  sight.dispose()
})
