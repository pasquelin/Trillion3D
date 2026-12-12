// A runtime made over a canvas stand-in (`runtime.fixture.ts`, `runtimeOf`) says nothing once
// disposed: its notices close with it, as a world's close when it stops (`handles.ts`,
// `worldDiagnostic`) — what a join its end left in flight says would else reach the runtimes made
// after it, which listen on every world's channel (`worldNoticeListeners`). A notice reaches them
// off the frame, once the channel's turn comes (`createDiagnosticChannel`): each is waited for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import { Scene } from './scene.ts'
import { noticesOf, runtimeOf } from './runtime.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('a runtime made over a canvas stand-in says nothing once disposed: its notices close with it', async (t) => {
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)))
  const heard: string[] = []
  t.after(
    worldNoticeListeners.subscribe(({ phase }) => {
      if (phase === 'proof-said') heard.push(phase)
    }),
  )
  const notices = noticesOf(runtime)
  assert.ok(notices, 'its notices')
  notices.say('proof-said', 'said while it runs')
  await turns(1)
  assert.deepEqual(heard, ['proof-said'], 'heard while it runs')
  runtime.dispose()
  notices.say('proof-said', 'said once disposed')
  await turns(1)
  assert.deepEqual(heard, ['proof-said'], 'nothing heard once disposed')
})
