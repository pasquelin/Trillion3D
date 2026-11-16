// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISTANCE_FIELD_OCCLUSION_RULES } from './distanceFieldOcclusionOptions.ts'
import { resolveSettingsInto, settingsDiffer, settingsRecord } from './settingRules.ts'

// A reading of a group's settings into the record a frame keeps, and its comparison with the one a
// pass was drawn with, allocate nothing: the rules are walked by index over their names and rules
// held in order, where a walk of their pairs made an iterator, and one a pair it took apart.

test('a group’s settings are read in place and compared allocating nothing', () => {
  const rules = DISTANCE_FIELD_OCCLUSION_RULES
  const options = {}
  const now = resolveSettingsInto(rules, options, settingsRecord(rules))
  const used = resolveSettingsInto(rules, options, settingsRecord(rules))
  assert.equal(settingsDiffer(rules, used, now), false, 'two readings of the same options agree')
  let other = 0
  const bytes = grown(() => {
    resolveSettingsInto(rules, options, now)
    if (settingsDiffer(rules, used, now)) other++
  }, [resolveSettingsInto, settingsDiffer])
  assert.equal(other, 0, 'the same at every reading')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} readings`)
})
