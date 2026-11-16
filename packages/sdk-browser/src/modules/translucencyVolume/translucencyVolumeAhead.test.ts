// The blended layers lit from the translucency lighting volume that a session gains have the
// volume's stages compiled before they join (`translucencyVolumeAhead`): its family fetched first
// where it has not come — a session that never held such a layer has not asked it —, then its code
// compiles them, no frame waiting. A layer not lit from it, the setting off or the module off fetch
// nothing. The family is served by the test; the session is what a join reads of one.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { loadTranslucencyVolumeCode } from './kit.fixture.ts'
import { translucencyVolumeAhead } from './ahead.ts'

/** What a join reads of a session, on a device of its own whose compiles land a turn later, with
 *  the session's `context`. */
function session(context: Record<string, unknown> = {}) {
  installGpuGlobals()
  const { device } = fakeDevice({ asyncPipelines: true })
  return { device, rt: { gpu: { device }, context } as unknown as WebgpuPagesRuntime }
}

/** The blended layers about to join, one wearing `surface`. */
const layers = (surface: PageSurface) => [{ surface }] as never

test('a lit glass about to join fetches the volume’s code where it has not come, and its stages are compiled, no frame waiting', async (t) => {
  const served = servedFamily('translucencyVolume', loadTranslucencyVolumeCode)
  t.after(() => served.restore())
  served.open()
  const { device, rt } = session()
  await translucencyVolumeAhead(rt, layers(G.standardSurface()))
  assert.equal(served.asked(), 1, 'its family fetched')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for its stages')
})

test('a layer not lit from the volume, the setting off or the module off fetch nothing', async (t) => {
  const served = servedFamily('translucencyVolume', loadTranslucencyVolumeCode)
  t.after(() => served.restore())
  served.open()
  const glass = layers(G.standardSurface())
  assert.equal(await translucencyVolumeAhead(session().rt, layers(G.basicSurface())), undefined)
  const off = session({ translucencyVolume: false })
  assert.equal(await translucencyVolumeAhead(off.rt, glass), undefined, 'the setting off')
  const stopped = session({ translucencyVolumeGate: { drawn: false } })
  assert.equal(await translucencyVolumeAhead(stopped.rt, glass), undefined, 'the module off')
  assert.equal(served.asked(), 0, 'nothing fetched')
})
