// The engine's frame time (`backendApi.ts` `backendTiming` `frameCpuMs`): the frame's lead from its
// tick (`../schedule/render.ts`) is the pace's CPU reading, which the device account begins each
// image by; its script alone is the stats' and the frame log's CPU time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from './drawnQuad.fixture.ts'
import { backendTiming } from './backendApi.ts'

test('the frame’s lead from its tick is the pace’s CPU reading; its script the frame log’s', async () => {
  const { rt } = await drawnQuad()
  const noted: number[] = [],
    logged: number[] = []
  Object.assign(rt.views.main.scale, { noteCpu: (ms: number) => void noted.push(ms) })
  rt.timing.logFrame = (ms) => void logged.push(ms)
  backendTiming(rt).frameCpuMs(2, 9)
  assert.deepEqual(noted, [9], 'the pace reads the lead: 9 ms from the tick')
  assert.deepEqual(logged, [2], 'the frame log the script: 2 ms')
})
