import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset, RagdollPart } from './ragdollAsset.ts'
import { assertRagdollAsset, checkRagdollAsset } from './ragdollCheck.ts'

/** A part on `bone` under `parent`, a spine part unless `change` says otherwise. */
const part = (bone: number, parent: number, change: Partial<RagdollPart> = {}): RagdollPart => ({
  bone,
  parent,
  role: 'spine',
  side: 0,
  center: [0, 0.1, 0],
  rotation: [0, 0, 0, 1],
  radius: 0.1,
  halfHeight: 0.05,
  mass: 10,
  joint: {
    position: [0, 0, 0],
    twistAxis: [0, 1, 0],
    planeAxis: [1, 0, 0],
    normalHalfCone: 0.5,
    planeHalfCone: 0.5,
    twistMin: -0.2,
    twistMax: 0.2,
  },
  ...change,
})

/** Each problem as `part field`. */
const named = (asset: RagdollAsset, hasBone?: (rank: number) => boolean) =>
  checkRagdollAsset(asset, hasBone).map(({ part: at, field }) => `${at} ${field}`)

test('an asset a ragdoll is made of has no problem', () => {
  assert.deepEqual(named({ parts: [part(0, -1), part(3, 0), part(5, 1), part(6, 1)] }), [])
})

test('every problem of every part is named by its rank and field, the check going on past each', () => {
  const joint = { ...part(0, -1).joint, twistMin: 0.5, twistMax: 0.1, planeHalfCone: 4 }
  const asset = {
    parts: [
      part(0, -1, { radius: 0, mass: -1 }),
      part(2, 0, { role: 'tail' as never, side: 2 as never }),
      part(2, 5, { halfHeight: -0.1, joint }),
      part(4, 0, { rotation: [0, 0, 0, 2], center: [0, Number.NaN, 0] }),
    ],
  }
  assert.deepEqual(named(asset), [
    '0 radius',
    '0 mass',
    '1 role',
    '1 side',
    '2 bone',
    '2 parent',
    '2 halfHeight',
    '2 joint.planeHalfCone',
    '2 joint.twistMax',
    '3 center',
    '3 rotation',
  ])
  const [first] = checkRagdollAsset(asset)
  assert.match(first.message, /radius 0 is not above 0/)
})

test('the tree: the root first, of parent -1; every other part under a part before it', () => {
  assert.deepEqual(named({ parts: [part(0, 0)] }), ['0 parent'])
  assert.deepEqual(named({ parts: [part(0, -1), part(1, -1)] }), ['1 parent'])
  assert.deepEqual(named({ parts: [part(0, -1), part(1, 1)] }), ['1 parent'])
  assert.deepEqual(named({ parts: [part(0, -1), part(1, 0.5)] }), ['1 parent'])
})

test('a bone a part, of its skeleton: by rank, any rank from 0 with no skeleton named', () => {
  const asset = { parts: [part(0, -1), part(7, 0), part(1.5, 0), part(-1, 0)] }
  assert.deepEqual(named(asset), ['2 bone', '3 bone'])
  assert.deepEqual(
    named(asset, (rank) => rank < 5),
    ['1 bone', '2 bone', '3 bone'],
  )
  assert.deepEqual(named({ parts: [part(0, -1), part(0, 0)] }), ['1 bone'])
})

test('the frames: unit turns and axes, the plane axis normal to the twist axis', () => {
  const joint = (change: object) => part(0, -1, { joint: { ...part(0, -1).joint, ...change } })
  assert.deepEqual(named({ parts: [joint({ twistAxis: [0, 2, 0] })] }), ['0 joint.twistAxis'])
  assert.deepEqual(named({ parts: [joint({ planeAxis: [0, 1, 0] })] }), ['0 joint.planeAxis'])
  assert.deepEqual(named({ parts: [joint({ position: [0, 0] })] }), ['0 joint.position'])
  assert.deepEqual(named({ parts: [part(0, -1, { rotation: [0, 0, 1] as never })] }), [
    '0 rotation',
  ])
})

test('whatever the asset holds, the check names it and throws nothing', () => {
  assert.deepEqual(named({ parts: [] }), ['-1 parts'])
  assert.deepEqual(named({} as RagdollAsset), ['-1 parts'])
  assert.deepEqual(named(null as unknown as RagdollAsset), ['-1 parts'])
  assert.deepEqual(named({ parts: [7 as unknown as RagdollPart] }), ['0 part'])
  const bare = named({ parts: [{ bone: 0, parent: -1 } as RagdollPart] })
  assert.ok(bare.includes('0 joint.twistAxis') && bare.includes('0 mass'), bare.join(', '))
})

test('the runtime refuses an asset by its first problem', () => {
  assert.throws(
    () => assertRagdollAsset({ parts: [part(0, -1, { mass: 0 })] }, () => true),
    /^RangeError: A ragdoll's part 0: mass 0 is not above 0\.$/,
  )
  assert.throws(() => assertRagdollAsset({ parts: [] }, () => true), /^RangeError: A ragdoll: /)
  assert.doesNotThrow(() => assertRagdollAsset({ parts: [part(0, -1)] }, (rank) => rank === 0))
})
