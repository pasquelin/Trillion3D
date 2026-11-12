// A view's temporal pass rigged (`rigViewTemporal`) changes that view's image alone: its own hold
// breaks, no revision every view reads moves, so a view added beside the main one restarts no
// other view's convergence. On the quad's runtime.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { families } from '../../session/host/families.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { addWebgpuView, removeWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { viewGpu } from '../../frame/backend/state/view.ts'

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
  await removeWebgpuView(rt, view)
})
