// A mesh's and a light's lighting channels by name are the writes their members make: the one
// frozen set of its mask, the world told the same, a copy read, and a set refused as the member
// refuses it (`isSwitchSet`), nothing written then.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { lampRecord } from '../../../sdk-core/src/world/light/lightRecord.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { nodeWrites } from '../../../sdk-core/src/scene/core/nodeEdits.ts'
import { fields, type Fields } from './fieldsFamily.ts'

/** The fields by name, loaded once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** Whether `run` passes, not throwing. */
function passes(run: () => void) {
  try {
    run()
    return true
  } catch {
    return false
  }
}

test('a set of switches by name is checked by TypeScript: it names each of them', () => {
  const mesh = new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  const channels: { readonly channel0: boolean } = byName.get(mesh, 'lightingChannels')
  assert.equal(channels.channel0, true)
  // @ts-expect-error -- a set of switches names each of them
  assert.throws(() => byName.set(mesh, 'lightingChannels', { channel0: true }))
})

test('a mesh’s and a light’s lighting channels by name are their members’ writes: the one frozen set, the world told the same', () => {
  const channels = { channel0: false, channel1: true, channel2: false }
  const [typed, named] = [light.point(), light.point()]
  let from = nodeWrites()
  typed.lightingChannels = channels
  const noted = nodeWrites() - from
  from = nodeWrites()
  byName.set(named, 'lightingChannels', channels)
  assert.equal(nodeWrites() - from, noted, 'the light’s write noted the same')
  assert.equal(named.lightingChannels, typed.lightingChannels, 'the one frozen set of its mask')
  assert.deepEqual(lampRecord(named, 'lamp', () => 10)!.lightingChannels, channels, 'its record')
  const mesh = new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  byName.set(mesh, 'lightingChannels', channels)
  assert.equal(mesh.lightingChannels, typed.lightingChannels)
  const read = byName.get(mesh, 'lightingChannels') as Record<string, boolean>
  assert.deepEqual(read, channels)
  read.channel0 = true
  assert.equal(mesh.lightingChannels.channel0, false, 'what is read is a copy')
})

test('a set of lighting channels by name is checked as its member checks it, nothing written when refused', () => {
  const mesh = new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  const held = mesh.lightingChannels
  const sets: unknown[] = [
    { channel0: true },
    { channel0: true, channel1: false, channel2: false, channel3: true },
    { channel0: 1, channel1: false, channel2: false },
    [true, false, false],
    'channel0',
    7,
    null,
  ]
  const refusal =
    /^TypeError: mesh\.lightingChannels: (must be \{ channel0, channel1, channel2 \}, each true or false, got |is never unset)/
  // A name read at run time, as a form or a saved file gives it: its value is checked there.
  const field = String('lightingChannels')
  for (const value of sets) {
    assert.throws(() => byName.set(mesh, field, value), refusal, String(value))
    assert.throws(() => Object.assign(mesh, { lightingChannels: value }), /lightingChannels/)
  }
  assert.equal(mesh.lightingChannels, held, 'nothing written')
  assert.throws(() => byName.set(mesh, field, sets[1]), /got \{"channel0":true,/)
  // What the member takes, by name too: any object of the three switches.
  const taken = Object.assign(Object.create(null), {
    channel2: true,
    channel1: true,
    channel0: true,
  })
  assert.deepEqual(
    [taken, { channel0: false, channel1: false, channel2: false }].map((value) => [
      passes(() => byName.set(mesh, 'lightingChannels', value)),
      passes(() => (mesh.lightingChannels = value)),
    ]),
    [
      [true, true],
      [true, true],
    ],
  )
})
