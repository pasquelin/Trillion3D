// The two readers of a view's exposure (`exposureAdapting`, `exposureChanged`) read the one meter it is metered by: a
// view with no meter, one that shows raw values and one that is not lit adapt toward nothing and change nothing, both
// readers agreeing; a view metered by a meter that moves and changed says so to both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { exposureAdapting, exposureChanged } from './frame.ts'
import { readyDevice, viewOf } from './exposureFrame.fixture.ts'

/** A view metered by a meter that adapts and whose settings changed, then left as `leave` makes it. */
async function metered(leave: (rt: ReturnType<typeof viewOf>) => void) {
  const { device } = await readyDevice()
  const rt = viewOf(device)
  Object.assign(rt.gpu, { exposure: { moving: true, changed: () => true } })
  leave(rt)
  return [exposureAdapting(rt), exposureChanged(rt)]
}

test('a metered view says its meter adapts and changed to both readers', async () => {
  assert.deepEqual(await metered(() => {}), [true, true])
})

test('no meter, raw values or no light: both readers say nothing moves', async () => {
  const cases = {
    'no meter': (rt: ReturnType<typeof viewOf>) => Object.assign(rt.gpu, { exposure: undefined }),
    'raw values': (rt: ReturnType<typeof viewOf>) =>
      Object.assign(rt.run, { diagnostic: 'normals' }),
    unlit: (rt: ReturnType<typeof viewOf>) => Object.assign(rt.lights.store, { unlit: true }),
  }
  for (const [name, leave] of Object.entries(cases))
    assert.deepEqual(await metered(leave), [false, false], name)
})
