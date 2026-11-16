// The end of an image lets go what the capsule shadows' passes were handed (`endCapsuleImage`, at
// the shadows' frame end): the frame's sources — the image's targets, the sky light's read, the
// lightmap — named by none of the session's records past it, so a module stopped between two images
// holds nothing through them; the next image writes them again before it reads them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { capsuleLightMask, capsuleSkyShadows, endCapsuleImage } from './host.ts'
import { castingSession } from './castingSession.fixture.ts'

test("an image's sources are let go at its end: a depth replaced since is named by none", async () => {
  const { rt, cam, depth, drawDepth } = castingSession()
  assert.ok(capsuleSkyShadows(rt, cam) && capsuleLightMask(rt, cam), 'both shadows prepared')
  const drawn = new WeakRef(depth())
  drawDepth()
  endCapsuleImage(rt)
  assert.ok(await collectUntil(() => drawn.deref() === undefined), 'the image’s depth let go')
  assert.ok(capsuleSkyShadows(rt, cam), 'the next image prepares them again')
})
