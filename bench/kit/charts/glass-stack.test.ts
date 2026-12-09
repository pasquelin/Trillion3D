// The glass chart's own facts (`glass-stack.ts`): what each load lays, up then down; what moves
// moves and stands on a paused clock; the world dressed without the pictures made by code nor the
// compiler, its cut-out a lattice; the order kept for each pixel switched on; every hue of the
// shadows' bay in both glasses. Its tour: `glass-stack-tour.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { pressControl } from '../controls.ts'
import { glassStackBottles } from './glassStackVessels.ts'
import { glassStackPanes, glassStackSpheres } from './glassStackLayers.ts'
import { panelled } from './charts.fixture.ts'
import { glassStack } from './glass-stack.ts'

/** How many nodes named `name` stand in the scene under `root`. */
function named(root: Object3D, name: string) {
  let count = 0
  root.traverse((node) => (count += node.name === name ? 1 : 0))
  return count
}

// Mutants: the stack laid at a fixed count, red on its panes; `shownNodes.show` never removing,
// red on the way down; the bottles laid by the panes' count, red on the bottles.
test('the glass chart lays the panes, the spheres and the bottles of each load, up then down', async (t) => {
  const { world } = await panelled(t, glassStack)
  const counts = (load: number) => [
    glassStackPanes(load),
    glassStackSpheres(load),
    glassStackBottles(load),
  ]
  const seen = () =>
    ['glassStack.pane', 'glassStack.sphere', 'glassStack.bottle'].map((name) =>
      named(world.scene, name),
    )
  assert.deepEqual(seen(), counts(4), 'the load a page opens at')
  assert.deepEqual(counts(4), [14, 12, 8])
  for (const load of [1, 24, 7, 1]) {
    pressControl('load', load)
    world.render()
    assert.deepEqual(seen(), counts(load), `load ${load}`)
  }
  assert.deepEqual(counts(1), [5, 3, 2], 'every case held at the least load')
})

// Mutants: the slider written from a time held at 0, red on its move; `animate` carrying state
// from frame to frame, red on the paused clock that writes nothing.
test('the glass chart moves its slider and its ball on the clock, and stands them paused', async (t) => {
  const { world } = await panelled(t, glassStack)
  const slider = world.scene.getObjectByName('glassStack.slider')!
  const ball = world.scene.getObjectByName('glassStack.ball')!
  world.render()
  const before = [slider.position.x, ball.position.x, ball.rotation.z]
  for (let tick = 0; tick < 6; tick++) world.render()
  const after = [slider.position.x, ball.position.x, ball.rotation.z]
  for (const [k, value] of after.entries()) assert.notEqual(value, before[k], `mover ${k} moved`)
  pressControl('pause', true)
  world.render()
  const paused = [slider.position.x, ball.position.x, ball.rotation.z]
  for (let tick = 0; tick < 4; tick++) world.render()
  assert.deepEqual(
    [slider.position.x, ball.position.x, ball.rotation.z],
    paused,
    'paused, nothing moves',
  )
})

// Mutants: the cut-out read from `engine.texture` unguarded, red on the headless world that has
// none; the sorted translucency left off, red on its setting.
test('the glass chart dresses without pictures made by code and sorts its layers per pixel', async (t) => {
  const { world } = await panelled(t, glassStack)
  for (let tick = 0; tick < 3; tick++) world.render()
  assert.equal(world.orderIndependentTranslucency.sortedTranslucentPixels, true)
  let lattice = 0
  world.scene.traverse((node) => {
    const paint = (
      node as { material?: { color?: { getHexString?: () => string }; transparent?: boolean } }
    ).material
    if (paint?.color?.getHexString?.() === 'ff8c1a' && !paint.transparent) lattice++
  })
  assert.ok(lattice >= 14, `the cut-out stands as a lattice of bars, ${lattice} found`)
})

// Mutant: the panes' glass picked by the hue's rank alone (`k % 2` beside `k % 4`), red on red,
// which is never transmissive.
test('in the shadows’ bay every hue stands in both glasses, at the least load and at the most', async (t) => {
  const { world } = await panelled(t, glassStack)
  for (const load of [1, 24]) {
    pressControl('load', load)
    const kinds = new Map<string, Set<boolean>>()
    world.scene.traverse((node) => {
      if (node.name !== 'glassStack.shadowPane' && node.name !== 'glassStack.bottle') return
      const paint = (node as unknown as { material: GlassPaint }).material
      const hue = paint.color.getHexString()
      kinds.set(hue, (kinds.get(hue) ?? new Set()).add((paint.transmission ?? 0) > 0))
    })
    assert.equal(kinds.size, 4, `load ${load}: four hues`)
    for (const [hue, seen] of kinds) assert.equal(seen.size, 2, `load ${load}: ${hue} in both`)
  }
})
/** What tells a glass's kind and hue: transmissive where it lets light through, its colour. */
type GlassPaint = { transmission?: number; color: { getHexString(): string } }
