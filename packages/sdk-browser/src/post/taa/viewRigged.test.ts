// A view's temporal pass rigged (`rigViewTemporal`) or set to another level on
// (`setWebgpuTemporalAntialiasing`) changes that view's image alone: its own hold breaks, its own
// convergence is counted anew, no revision every view reads moves, so a view added beside the main
// one, or one view's level, restarts no other view's convergence. On the quad's runtime.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { families } from '../../session/host/families.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { addWebgpuView, removeWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { viewGpu } from '../../frame/backend/state/view.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { captureColorView } from '../../frame/io/colorCapture.ts'
import { isTaaLevelOn } from './levels.ts'
import { setWebgpuTemporalAntialiasing } from './prepare.ts'

// The effects' code, which a view's frame draws with, arrived.
await families.effects.load()

test('a page view added rigs its own temporal pass and moves no revision the main view reads', async () => {
  const { rt } = await drawnQuad()
  const causes: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => (causes.push(cause), changed(cause)),
  })
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  assert.ok(viewGpu(rt, view).temporal, 'the view rigged a pass of its own')
  assert.ok(!causes.includes(CAUSE.taaRigged), 'its rig moves no revision every view reads')
  setWebgpuTemporalAntialiasing(rt, 'off', view)
  assert.ok(!causes.includes(CAUSE.taaLevel), 'turned off, it moves none either')
  await removeWebgpuView(rt, view)
})

test('a capture of two images turns its own view’s pass off and moves no revision the main view reads', async () => {
  const { rt } = await drawnQuad()
  const causes: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => (causes.push(cause), changed(cause)),
  })
  // Two images: the last drawn without the pass (`stopCaptureAccumulation`).
  Object.assign(rt.context, { cutViewCaptureDelay: 2 })
  await captureColorView(rt, camera(), { width: 16, height: 16 })
  assert.ok(!causes.includes(CAUSE.taaLevel), 'the capture’s pass is its own view’s')
})

test('a view’s level changed between two levels on counts that view’s convergence anew and moves no revision another view reads', async () => {
  const { rt } = await drawnQuad()
  const causes: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => (causes.push(cause), changed(cause)),
  })
  const main = viewGpu(rt, rt.views.main)
  assert.ok(main.temporal && isTaaLevelOn(main.temporalLevel), 'the main view runs its pass')
  const level = main.temporalLevel === 'high' ? 'medium' : 'high'
  setWebgpuTemporalAntialiasing(rt, level)
  assert.equal(main.temporalLevel, level)
  assert.ok(!causes.includes(CAUSE.taaLevel), 'no revision every view reads moved')
  assert.equal(main.temporal.frame.resourcesSeen, -1, 'its own convergence counted anew')
})
