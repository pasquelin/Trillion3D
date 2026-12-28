// The hardware benchmark of a world measures once no compile is in flight on its device
// (`compilesDone`): measured beside the first world's compiles, it kept `smooth` — no shadow at
// all — for the adapter, and every world after it drew none (#1679).
import test from 'node:test'
import assert from 'node:assert/strict'
import { trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { compilesDone } from './compilesDone.ts'

test('the wait settles once every compile in flight on the device landed, those asked meanwhile too', async () => {
  const device = {} as GPUDevice
  const pending = () => {
    let land = () => {}
    const compile = new Promise<void>((done) => (land = done))
    return { compile, land }
  }
  const first = pending(),
    second = pending()
  trackSwapped(device, first.compile, 'first')
  let done = false
  const waiting = compilesDone(device).then(() => void (done = true))
  await Promise.resolve()
  assert.equal(done, false, 'a compile in flight')
  // One asked while the wait waits is waited for too.
  trackSwapped(device, second.compile, 'second')
  first.land()
  await turns(1)
  assert.equal(done, false, 'the second still in flight')
  second.land()
  await waiting
  assert.equal(done, true)
  assert.equal(await compilesDone(undefined), undefined, 'no device: at once')
})
