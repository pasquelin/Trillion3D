// A frame's part held for its slot is sent at the tick that releases it (`slot.ts` `sendPart`): the
// loop's account of the device takes it as sent there, its script run when its frame was drawn
// (`deviceAccount.ts` `deviceTook`'s `sent`), where a frame's own submit follows its script.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { accountOf } from './deviceAccount.ts'
import { holdsImage } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'

test('a part held for its slot is taken as sent at the tick that releases it; a frame’s own submit as sent after its script', async () => {
  // The images a refresh later: each on the canvas two ticks after its frame.
  const { rt, tick } = await slottedQuad(2)
  const account = accountOf(rt.run),
    last = () => (account.took - 1) % account.sent.length
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.equal(account.sent[last()], 0, 'the frame of refresh 0 sent its own submit')
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  const took = account.took
  tick(2, true)
  assert.equal(account.took, took + 1, 'the held part sent at refresh 2')
  assert.equal(account.sent[last()], 1, 'taken as sent at the tick that released it')
  assert.equal(account.begun[last()], 2 * HZ120, 'that tick')
  assert.equal(rt.run.sendingHeld, false, 'no submit after it taken as held')
})
