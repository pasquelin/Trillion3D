// What the frame tells the pools of the bounce's probes (`followProbeInputs`, `restartOnLightChange`), on a world drawn on the fake device:
// each input the light they hold depends on, told once where it moved, and nothing at rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHADOW_LIMITS,
  camera,
  disposeRuntimeRun,
  quadScene,
} from '../backend/testScenes.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { followProbeInputs } from './followProbeInputs.ts'
import { flushWebgpuPages } from './flush.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

// Mutants: the patterns or the atlas left out of `restartOnLightChange`, red on their row; the resources told whole (`imageResources` left
// out of `probeInputsMoved`), red on the clear colour; a turn told as a move, red on its row; the atlas's light told at its edges
// alone (`settling` never told), red on the last rows.
test('each image tells the probes what moved of what they hold, and at rest nothing', async (t) => {
  const scene = quadScene()
  const { rt } = await drawnQuad({ viewport: [64, 48] }, scene, { limits: SHADOW_LIMITS })
  rt.lights.store.setView('lit')
  t.after(() => disposeRuntimeRun(rt, scene))
  const view = camera()
  const image = async () => {
    // The view's own hold broken: an image is drawn whatever moved.
    rt.run.gate.breakView(CAUSE.targetsResized)
    renderWebgpuPages(rt, view)
    await flushWebgpuPages(rt, { image: false })
    await new Promise((settle) => setTimeout(settle))
  }
  rt.lights.store.add({
    id: 'sun',
    kind: 'directional',
    color: [1, 1, 1],
    intensity: 3,
    direction: [0, -1, 0],
    castsShadow: false,
  })
  for (let k = 0; k < 40 && !(rt.bounce.probes && !rt.bounce.waking); k++) await image()
  const probes = rt.bounce.probes
  assert.ok(probes, `it rigs them: ${rt.bounce.reason}`)
  for (let k = 0; k < 12; k++) await image()
  const restart = t.mock.method(probes, 'restart'),
    inputs = t.mock.method(probes, 'inputsMoved'),
    drawn = t.mock.method(probes, 'viewDrawn')
  /** What the image after `change` tells: whether the series restarted, the inputs moved, the view moved and turned. */
  const told = async (change: () => unknown) => {
    for (const mock of [restart, inputs, drawn]) mock.mock.resetCalls()
    change()
    await image()
    const last = drawn.mock.calls.at(-1)!.arguments
    return [restart.mock.callCount() > 0, inputs.mock.callCount() > 0, last[1], last[2]]
  }
  const still = [false, false, false, false],
    { bounce } = rt
  assert.deepEqual(await told(() => {}), still, 'at rest')
  assert.deepEqual(await told(() => bounce.skyEpoch++), [true, false, false, false], 'the sky')
  assert.deepEqual(
    await told(() => (bounce.lightPatterns = 1e6)),
    [true, false, false, false],
    'the light patterns',
  )
  assert.deepEqual(
    await told(() => (bounce.surfaceAtlasOn = !bounce.surfaceAtlasOn)),
    [true, false, false, false],
    'the surface atlas turned on or off',
  )
  const cause = (name: number) => () => rt.run.gate.resourcesChanged(name)
  assert.deepEqual(await told(cause(CAUSE.materialChanged)), [false, true, false, false])
  assert.deepEqual(await told(cause(CAUSE.clearColor)), still, 'only the image shows it')
  const turned = await told(() => {
    view.rotation.y += 0.3
    view.updateMatrixWorld(true)
  })
  assert.deepEqual(turned, [false, false, false, true], 'the view turned about its eye')
  // An atlas at work, told straight: this world has none.
  const settling = t.mock.method(probes, 'inputsSettling')
  const atlas = { busy: true, landings: { waiting: false }, settings: {}, demanded: false }
  inputs.mock.resetCalls()
  rt.surfaceAtlas = atlas as unknown as NonNullable<typeof rt.surfaceAtlas>
  for (const [busy, moves, settles] of [
    [false, 0, 0],
    [true, 1, 1],
    [true, 1, 2],
    [true, 1, 3],
    [false, 2, 3],
    [false, 2, 3],
  ] as const) {
    atlas.busy = busy
    followProbeInputs(rt, rt.run.gate.cam, probes)
    const calls = [inputs.mock.callCount(), settling.mock.callCount()]
    assert.deepEqual(calls, [moves, settles], 'a move at its two edges, light that settles between')
  }
  rt.surfaceAtlas = undefined
})
