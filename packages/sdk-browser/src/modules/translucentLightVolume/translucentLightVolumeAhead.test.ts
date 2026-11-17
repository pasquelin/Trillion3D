// The blended layers lit from the translucent light volume that a session gains have the
// volume's stages compiled before they join (`translucentLightVolumeAhead`): its family fetched first
// where it has not come — a session that never held such a layer has not asked it —, then its code
// compiles them, no frame waiting. A layer not lit from it, the setting off or the module off fetch
// nothing; a code refused within its pause, or a session closed, keeps no join waiting. The family
// is served by the test; the session is what a join reads of one.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { loadTranslucentLightVolumeCode } from './kit.fixture.ts'
import { translucentLightVolumeAhead } from './ahead.ts'

/** What a join reads of a session, on a device of its own whose compiles land a turn later, with
 *  the session's `context` and its `signal`. */
function session(context: Record<string, unknown> = {}, signal?: AbortSignal) {
  installGpuGlobals()
  const { device } = fakeDevice({ asyncPipelines: true })
  return { device, rt: { gpu: { device }, context, signal } as unknown as WebgpuPagesRuntime }
}

/** Whether the join of `joining` has ended within a turn. */
async function endsAtOnce(joining: Promise<unknown>) {
  let ended = false
  void joining.then(() => void (ended = true))
  await turn()
  return ended
}

/** The blended layers about to join, one wearing `surface`. */
const layers = (surface: PageSurface) => [{ surface }] as never

test('a lit glass about to join fetches the volume’s code where it has not come, and its stages are compiled, no frame waiting', async (t) => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  t.after(() => served.restore())
  served.open()
  const { device, rt } = session()
  await translucentLightVolumeAhead(rt, layers(G.standardSurface()))
  assert.equal(served.asked(), 1, 'its family fetched')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for its stages')
})

test('a layer not lit from the volume, the setting off or the module off fetch nothing', async (t) => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  t.after(() => served.restore())
  served.open()
  const glass = layers(G.standardSurface())
  assert.equal(await translucentLightVolumeAhead(session().rt, layers(G.basicSurface())), undefined)
  const off = session({ translucentLightVolume: false })
  assert.equal(await translucentLightVolumeAhead(off.rt, glass), undefined, 'the setting off')
  const stopped = session({ translucentLightVolumeGate: { drawn: false } })
  assert.equal(await translucentLightVolumeAhead(stopped.rt, glass), undefined, 'the module off')
  assert.equal(served.asked(), 0, 'nothing fetched')
})

test('a glass joining while the volume’s code rests after a refusal waits not its pause out', async (t) => {
  // A round refused whole (`HTTP_ATTEMPTS`) a moment ago, the clock held: its pause runs.
  const served = servedFamily(
    'translucentLightVolume',
    loadTranslucentLightVolumeCode,
    HTTP_ATTEMPTS,
  )
  t.after(() => served.restore())
  t.after(stillClock(1000))
  served.open()
  served.demand.get()
  await served.demand.settled()
  assert.equal(served.demand.resting(), true)
  const joining = translucentLightVolumeAhead(session().rt, layers(G.standardSurface()))
  assert.equal(await endsAtOnce(joining), true, 'the join goes on at once')
  assert.equal(await joining, undefined, 'its stages left to the image that makes the volume')
  assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
})

test('a glass joining a closed session waits not for the volume’s code on its way', async (t) => {
  // The code asked, never served: its round runs on.
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  t.after(() => served.restore())
  const closing = new AbortController()
  closing.abort(new Error('SESSION_CLOSED'))
  const joining = translucentLightVolumeAhead(
    session({}, closing.signal).rt,
    layers(G.standardSurface()),
  )
  assert.equal(await endsAtOnce(joining), true, 'the join leaves its wait')
  assert.equal(await joining, undefined, 'nothing compiled')
})
