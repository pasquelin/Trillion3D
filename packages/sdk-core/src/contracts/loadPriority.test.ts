// One load priority scale (`loadPriority.ts`): a word names its mark, a whole number from 0 to 255
// stands as itself, anything else is refused by name; a partition's source takes both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LOAD_PRIORITY, isLoadPriority, priorityValue } from './loadPriority.ts'
import { prioritySetting, resolveSetting, settingFits } from './settingRules.ts'
import { STREAMING_SOURCE_RULES } from './streamingSourceOptions.ts'

test('a word of the scale names its mark; a number stands as itself', () => {
  const rule = prioritySetting('priority')
  assert.equal(resolveSetting(rule), LOAD_PRIORITY.normal)
  assert.equal(resolveSetting(rule, 'critical' as never), 0)
  assert.equal(resolveSetting(rule, 'deferred' as never), 255)
  assert.equal(resolveSetting(rule, 64), 64)
  assert.equal(priorityValue('low'), 192)
  assert.ok(isLoadPriority('high') && isLoadPriority(0) && !isLoadPriority(256))
})

test('a priority the scale does not take is refused by name, saying what it takes', () => {
  const rule = prioritySetting('priority')
  for (const wrong of ['urgent', 256, -1, 1.5, 'toString'])
    assert.equal(settingFits(rule, wrong), false, String(wrong))
  assert.throws(
    () => resolveSetting(rule, 'urgent' as never),
    /priority: must be one of 'critical', 'high', 'normal', 'low', 'deferred', or a whole number/,
  )
})

test("a partition's source takes the words and the numbers alike", () => {
  assert.equal(resolveSetting(STREAMING_SOURCE_RULES.priority, 'high' as never), 64)
  assert.equal(resolveSetting(STREAMING_SOURCE_RULES.priority, 3), 3)
})

test("the view's own priority as a streaming source takes the words too", async () => {
  const { resolveWorldStreaming } = await import('./worldStreamingOptions.ts')
  assert.equal(resolveWorldStreaming({ worldStreamingPriority: 'critical' as never }).priority, 0)
  assert.equal(resolveWorldStreaming({}).priority, 128)
})
