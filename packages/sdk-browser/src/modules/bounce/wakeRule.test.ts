// A session waking for the bounce's code wakes once no rig is owed (`wakeBounce`, `bounceRigOwed`):
// the probes rigged, or a rig refused — a reason owes none (`bounceHasLight`) —, the kernels its
// image reads answered; told once. One that still owes its rig waits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { wakeBounce } from '../../frame/prepare/bounce.ts'
import { gatherRuntime } from './gatherRuntime.fixture.ts'

test('a waking session wakes once its rig was refused, told once; while it owes it, it waits', () => {
  const { device } = fakeDevice()
  const rt = gatherRuntime(device, {})
  const told: number[] = []
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => void told.push(cause) } })
  rt.bounce.waking = true
  wakeBounce(rt, true)
  assert.equal(rt.bounce.waking, true, 'its rig owed: it waits')
  rt.bounce.reason = 'bounce unavailable: refused'
  wakeBounce(rt, false)
  assert.equal(rt.bounce.waking, true, 'its kernels unanswered: it waits')
  wakeBounce(rt, true)
  assert.deepEqual([rt.bounce.waking, told.length], [false, 1], 'refused: woken, told once')
  wakeBounce(rt, true)
  assert.equal(told.length, 1, 'nothing more once woken')
})
