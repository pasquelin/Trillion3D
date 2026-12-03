// The end of an image lets go what the body shadows' passes were handed (`endCapsuleImage`, at
// the shadows' frame end): the frame's sources — the image's targets, the sky light's read, the
// lightmap — named by none of the session's records past it, so a module stopped between two images
// holds nothing through them; the next image writes them again before it reads them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { capsuleLightMask, capsuleSkyShadows, endCapsuleImage } from './host.ts'
import { castingSession } from './castingSession.fixture.ts'
import { pagedShadowImageDropped } from '../pagedShadow/frame/pagedShadowFrameEnd.ts'

test("an image's sources are let go at its end: a depth replaced since is named by none", async () => {
  const { rt, cam, depth, drawDepth } = castingSession()
  assert.ok(capsuleSkyShadows(rt, cam) && capsuleLightMask(rt, cam), 'both shadows prepared')
  const drawn = new WeakRef(depth())
  drawDepth()
  endCapsuleImage(rt)
  assert.ok(await collectUntil(() => drawn.deref() === undefined), 'the image’s depth let go')
  assert.ok(capsuleSkyShadows(rt, cam), 'the next image prepares them again')
})

// Fails where the image's end leaves the direct casters or the indirect owners listed: the session
// then keeps the last object's node and skeleton for as long as it lives.
test('an object taken out of the scene is named by none of the casters past the image’s end', async () => {
  const { rt, cam } = castingSession()
  assert.ok(capsuleSkyShadows(rt, cam) && capsuleLightMask(rt, cam), 'both shadows prepared')
  const layout = rt.layout as unknown as {
    selectionRoots: { pages: { drawSource: { node: object } }[] }[]
  }
  const taken = new WeakRef(layout.selectionRoots[0].pages[0].drawSource.node)
  layout.selectionRoots = []
  assert.equal(capsuleSkyShadows(rt, cam), undefined, 'the next image casts nothing')
  endCapsuleImage(rt)
  assert.ok(await collectUntil(() => taken.deref() === undefined), 'the object let go')
})

// Fails where a dropped image lets go of the capsule records only through a shadow plan: an image
// dropped with none keeps its depth named until the next capsule image.
test('an image dropped unsubmitted lets go its sources as a frame end does, with no shadow plan standing', async () => {
  const { rt, cam, depth, drawDepth } = castingSession()
  assert.ok(capsuleSkyShadows(rt, cam) && capsuleLightMask(rt, cam), 'both shadows prepared')
  const drawn = new WeakRef(depth())
  drawDepth()
  pagedShadowImageDropped(rt)
  assert.ok(
    await collectUntil(() => drawn.deref() === undefined),
    'the dropped image’s depth let go',
  )
})
