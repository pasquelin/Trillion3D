// The movers' list is the traced rays' alone (#1598): where the rays are marched through the world field — the path every world built
// at run time takes — no pass of the view probes reads the list, so an image where a pose moved lists none for them, as a still world lists
// none: the march tells a hit on a mover by its placement's pose (`spHitPlacementMoving`), and nothing reads the mover's level, which is gone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatchedEntries } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { encodeProbeImage, probesRuntime } from '../deferred/viewProbesRuntime.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The probes' runtime over a cut of two roots whose pose moved (`moving`) or not: its tables and the poses the last drawn frame drew, as
 *  every path holds them; no scene trace (the rays marched). Images are drawn until the march is dispatched, a hundred at most. */
async function imagesOf(moving: boolean) {
  const { h, rt, encode } = await probesRuntime()
  const cut = { views: { nodes: h.view(), frames: h.view(), worlds: h.view(), tree: h.view() } }
  const selection = {
    posesMoving: moving,
    previous: h.view(),
    worlds: h.view(),
    cutTables: () => cut,
  }
  Object.assign(rt.run, { gpuSelection: selection })
  Object.assign(rt.layout, { selectionRoots: [{}, {}] })
  await encode()
  for (let image = 0; image < 100; image++) {
    if (dispatchedEntries(h.dispatches).includes('traceScene')) break
    Object.assign(rt.run, { frame: rt.run.frame + 1 })
    encodeProbeImage(rt, h.encoder)
    await turns(1)
  }
  return dispatchedEntries(h.dispatches)
}

for (const moving of [true, false]) {
  const world = moving ? 'where a pose moved' : 'in a still world'
  test(`marched rays list no mover for the view probes, ${world}`, async () => {
    const entries = await imagesOf(moving)
    assert.ok(entries.includes('traceScene'), `the march reached: ${entries.join(', ')}`)
    assert.ok(
      !entries.includes('clearMovers') && !entries.includes('listMovers'),
      entries.join(', '),
    )
    for (const level of ['moverRays', 'clearMoverLight', 'levelTexel', 'spreadLevel'])
      assert.ok(!entries.includes(level), `no pass of the mover's level (${level})`)
  })
}
