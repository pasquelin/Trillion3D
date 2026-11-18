import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../contracts/cache.ts'
import {
  channelIndex,
  channelsMeet,
  COLLISION_CHANNELS,
  COLLISION_PROFILES,
  defaultProfile,
  filterKey,
  resolveCollision,
} from './collisionChannels.ts'

test('there are 64 channels: the engine eight, six reserved, fifty the game names', () => {
  assert.equal(COLLISION_CHANNELS.length, 64)
  assert.equal(channelIndex('scenery'), 0)
  assert.equal(channelIndex('breakable'), 7)
  assert.equal(channelIndex('reserved1'), 8)
  assert.equal(channelIndex('custom1'), 14)
  assert.equal(channelIndex('custom50'), 63)
  assert.equal(channelIndex(20), 20)
  assert.throws(() => channelIndex(64), /COLLISION_CHANNEL|does not exist/)
  assert.throws(() => channelIndex('nope' as never), /does not exist/)
})

test('a profile stops every channel it does not name', () => {
  const solid = resolveCollision({ profile: 'solid' }, 'solid')
  assert.equal(solid.stop, (1n << 64n) - 1n)
  assert.equal(solid.sense, 0n)
  assert.equal(solid.channel, 0)
  assert.deepEqual([solid.query, solid.physics], [true, true])
  const avatar = resolveCollision({ profile: 'avatar' }, 'solid')
  assert.equal(avatar.channel, channelIndex('avatar'))
  assert.equal(avatar.stop & (1n << BigInt(channelIndex('sight'))), 0n)
})

test('a zone senses the eight engine channels and stops the rest, on queries alone', () => {
  const zone = resolveCollision({ profile: 'zone' }, 'solid')
  const engine = COLLISION_CHANNELS.slice(0, 8)
  assert.equal(
    zone.sense,
    engine.reduce((mask, channel) => mask | (1n << BigInt(channelIndex(channel))), 0n),
  )
  assert.equal(zone.stop, ((1n << 64n) - 1n) ^ zone.sense)
  assert.deepEqual([zone.query, zone.physics], [true, false])
})

test('responses, channel and enabled override the profile, by name or by number', () => {
  const body = resolveCollision(
    {
      profile: 'prop',
      channel: 'custom3',
      responses: { avatar: 'ignore', 30: 'sense' },
      enabled: 'simulation',
    },
    'solid',
  )
  assert.equal(body.channel, 16)
  assert.equal(body.stop & (1n << 2n), 0n)
  assert.equal(body.sense, 1n << 30n)
  assert.deepEqual([body.query, body.physics], [false, true])
  assert.throws(
    () => resolveCollision({ responses: { avatar: 'nope' as never } }, 'solid'),
    /does not exist: ignore, sense, stop/,
  )
  assert.throws(() => resolveCollision({ profile: 'Nope' as never }, 'solid'), /Nope/)
})

test('an enabled that names none of the four is refused by its own code, the four listed', () => {
  assert.throws(
    () => resolveCollision({ enabled: 'nope' as never }, 'solid'),
    (error: unknown) => {
      assert.ok(error instanceof EngineError)
      assert.equal(error.code, 'COLLISION_ENABLED')
      assert.match(error.message, /"nope" does not exist: off, queries, simulation, both\./)
      assert.deepEqual(error.details, { enabled: 'nope' })
      return true
    },
  )
  // A word every object inherits is no switch either.
  assert.throws(() => resolveCollision({ enabled: 'toString' as never }, 'solid'), {
    code: 'COLLISION_ENABLED',
  })
})

test('a response or a profile named by a word every object inherits is refused by its own code, naming it', () => {
  // Read off the tables as any key, `toString` was a response neither stop nor sense — ignored,
  // silently — and a profile of no fields, refused as an enabled of `undefined`.
  for (const response of ['toString', 'constructor', '__proto__', 'hasOwnProperty'])
    assert.throws(
      () => resolveCollision({ responses: { avatar: response as never } }, 'solid'),
      (error: unknown) => {
        assert.ok(error instanceof EngineError)
        assert.equal(error.code, 'COLLISION_RESPONSE')
        assert.match(error.message, new RegExp(`"${response}" for channel "avatar" does not exist`))
        assert.deepEqual(error.details, { channel: 'avatar', response })
        return true
      },
    )
  for (const profile of ['toString', 'constructor', '__proto__', 'valueOf']) {
    const refused = (error: unknown) => {
      assert.ok(error instanceof EngineError)
      assert.equal(error.code, 'COLLISION_PROFILE', profile)
      assert.match(error.message, new RegExp(`"${profile}" does not exist`))
      assert.deepEqual(error.details, { profile })
      return true
    }
    assert.throws(() => resolveCollision({ profile: profile as never }, 'solid'), refused)
    assert.throws(() => resolveCollision(undefined, profile as never), refused, 'as a fallback')
  }
})

test('two bodies meet by the lesser of what each answers to the other', () => {
  const stone = resolveCollision(undefined, 'solid')
  const crate = resolveCollision(undefined, 'prop')
  const trigger = resolveCollision({ profile: 'trigger' }, 'solid')
  const ghost = resolveCollision({ profile: 'prop', responses: { scenery: 'ignore' } }, 'solid')
  assert.equal(channelsMeet(stone, crate), 'stop')
  assert.equal(channelsMeet(crate, crate), 'stop')
  assert.equal(channelsMeet(trigger, crate), 'sense')
  assert.equal(channelsMeet(crate, trigger), 'sense')
  assert.equal(channelsMeet(ghost, stone), 'ignore')
  assert.equal(channelsMeet(stone, ghost), 'ignore')
})

test('a body names its profile by its motion: static is solid, dynamic a prop', () => {
  assert.equal(defaultProfile('static'), 'solid')
  assert.equal(defaultProfile('dynamic'), 'prop')
  assert.equal(defaultProfile('kinematic'), 'movingSolid')
  assert.equal(defaultProfile('dynamic', true), 'movingZone')
  assert.ok(Object.keys(COLLISION_PROFILES).includes('trigger'))
})

test('two collisions of one filter share a key, a static one and a moving one do not', () => {
  const a = resolveCollision(undefined, 'prop')
  assert.equal(
    filterKey(a, false),
    filterKey(resolveCollision({ profile: 'prop' }, 'solid'), false),
  )
  assert.notEqual(filterKey(a, false), filterKey(a, true))
})
