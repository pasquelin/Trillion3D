// The movers' list reached in the frame (#1598): where a pose moved, the image that casts screen probes lists the movers from the cut's tables
// before its scene stage, whatever path its rays take — here a world with no scene trace, its rays marched through the global distance field,
// the path every world built at run time takes —; a still world lists none and its passes are the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatchedEntries } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { encodeProbeImage, probesRuntime } from '../deferred/screenProbesRuntime.fixture.ts'

/** The probes' runtime over a cut of two roots whose pose moved (`moving`) or not: its tables and the poses the last drawn frame drew, as
 *  every path holds them; no scene trace (the rays marched). Images are drawn until the listing's kernels are made, a hundred at most. */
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
    if (dispatchedEntries(h.dispatches).includes('listMovers')) break
    Object.assign(rt.run, { frame: rt.run.frame + 1 })
    encodeProbeImage(rt, h.encoder)
    await new Promise((done) => setImmediate(done))
  }
  return { entries: dispatchedEntries(h.dispatches), rt }
}

test('where a pose moved, the movers are listed on the path whose rays are marched, before the scene stage that marches them', async () => {
  const { entries } = await imagesOf(true)
  const listed = entries.lastIndexOf('listMovers')
  assert.ok(listed >= 0, `the listing reached: ${entries.join(', ')}`)
  assert.equal(entries[listed - 1], 'clearMovers', 'the list cleared first')
  assert.equal(entries[listed + 1], 'traceScene', 'then the scene stage, the march')
})

test('a still world lists no mover, on any image', async () => {
  const { entries } = await imagesOf(false)
  assert.ok(!entries.includes('clearMovers') && !entries.includes('listMovers'), entries.join(', '))
})
