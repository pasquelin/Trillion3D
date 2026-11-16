import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALL_LIGHT_GROUPS_MASK,
  DEFAULT_LIGHT_GROUPS,
  DEFAULT_LIGHT_GROUPS_MASK,
  LIGHT_GROUP_COUNT,
  internLightGroups,
  lightGroupMask,
  lightGroupsRefusal,
  storedChannelsOf,
  storedLightGroups,
} from './lightGroupsAbi.ts'

/** The channels of `mask`, a plain set: channel `n` is bit `n`. */
const channelsOf = (mask: number) => ({
  channel0: (mask & 1) !== 0,
  channel1: (mask & 2) !== 0,
  channel2: (mask & 4) !== 0,
})

test('the default is channel 0 alone, and a word that holds none says it', () => {
  assert.deepEqual(DEFAULT_LIGHT_GROUPS, { channel0: true, channel1: false, channel2: false })
  assert.equal(lightGroupMask(DEFAULT_LIGHT_GROUPS), DEFAULT_LIGHT_GROUPS_MASK)
  assert.equal(storedLightGroups(DEFAULT_LIGHT_GROUPS_MASK), 0)
  assert.equal(storedChannelsOf(DEFAULT_LIGHT_GROUPS), 0)
  assert.equal(storedChannelsOf(channelsOf(6)), 7)
  assert.equal(storedLightGroups(storedLightGroups(5)), 5, 'the same operation back')
})

test('every mask is one frozen set, channel n the bit n', () => {
  assert.equal(ALL_LIGHT_GROUPS_MASK, (1 << LIGHT_GROUP_COUNT) - 1)
  for (let mask = 0; mask <= ALL_LIGHT_GROUPS_MASK; mask++) {
    const channels = internLightGroups(channelsOf(mask))
    assert.equal(lightGroupMask(channels), mask)
    assert.equal(internLightGroups(channelsOf(mask)), channels, 'the same object a mask')
    assert.ok(Object.isFrozen(channels))
  }
  assert.deepEqual(internLightGroups(channelsOf(6)), channelsOf(6))
  assert.equal(DEFAULT_LIGHT_GROUPS, internLightGroups(channelsOf(1)))
})

test('a set is the three names, each true or false, and no other', () => {
  assert.equal(lightGroupsRefusal('lightGroups', channelsOf(0)), undefined)
  for (const bad of [
    null,
    1,
    {},
    { channel0: true },
    { channel0: true, channel1: 0, channel2: false },
    { channel0: true, channel1: false, channel2: false, channel3: true },
  ])
    assert.match(
      lightGroupsRefusal('lightGroups', bad)!,
      /^lightGroups is \{ channel0/,
    )
})
