import test from 'node:test'
import assert from 'node:assert/strict'
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import { createScaleControl } from './scaleControl.ts'
import { CADENCE } from '../loop/cadenceTally.ts'

test('ten thousand display ticks counted create no object: the tick, the refreshes given none, the tick left out', () => {
  // A 120 Hz display read by a timer rounded to the millisecond — integers, which a call passes
  // without a box of the caller's —, its refresh measured first; then every third tick two
  // refreshes after the last, a refresh the browser gave none for.
  const control = createScaleControl(undefined)
  for (let k = 0; k < 60; k++) control.tick(Math.round((k * 1000) / 120))
  assert.ok(control.refreshMs !== null, 'the refresh measured')
  const at = (i: number) => Math.round(((i + Math.floor(i / 3)) * 1000) / 120)
  let k = 60
  const ticks = grown(() => {
    control.ticked(at(k++))
    control.tally[control.spacedByPace ? CADENCE.paceTicks : CADENCE.capTicks]++
  }, [control.ticked])
  assert.ok(control.tally[CADENCE.missedTicks] > 0, 'the refreshes given no tick counted')
  assert.ok(ticks < SAMPLES, `display ticks: ${ticks} bytes over ${SAMPLES} ticks`)
})
