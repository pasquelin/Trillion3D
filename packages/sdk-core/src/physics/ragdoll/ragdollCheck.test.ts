import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset, RagdollPart } from './ragdollAsset.ts'
import { assertRagdollAsset, checkRagdollAsset, checkRagdollTuning } from './ragdollCheck.ts'
import { part } from './ragdollAsset.fixture.ts'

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
      part(2, 0, { role: 'tail', side: 2 }),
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

test("a bone's name, given, is a name: none of the skeleton's is read here, its binding's", () => {
  const asset = (...names: unknown[]) => ({
    parts: names.map((boneName, k) => part(k, k - 1, { boneName } as Partial<RagdollPart>)),
  })
  assert.deepEqual(named(asset('pelvis', undefined, 'thigh_l')), [])
  assert.deepEqual(named(asset('', 7, null, 'spine')), ['0 boneName', '1 boneName', '2 boneName'])
})

test('the frames: unit turns and axes, the plane axis normal to the twist axis', () => {
  const joint = (change: object) => part(0, -1, { joint: { ...part(0, -1).joint, ...change } })
  assert.deepEqual(named({ parts: [joint({ twistAxis: [0, 2, 0] })] }), ['0 joint.twistAxis'])
  assert.deepEqual(named({ parts: [joint({ planeAxis: [0, 1, 0] })] }), ['0 joint.planeAxis'])
  assert.deepEqual(named({ parts: [joint({ position: [0, 0] })] }), ['0 joint.position'])
  assert.deepEqual(named({ parts: [part(0, -1, { rotation: [0, 0, 1] })] }), ['0 rotation'])
})

test('whatever the asset holds, the check names it and throws nothing', () => {
  assert.deepEqual(named({ parts: [] }), ['-1 parts'])
  assert.deepEqual(named({} as RagdollAsset), ['-1 parts'])
  assert.deepEqual(named(null as unknown as RagdollAsset), ['-1 parts'])
  assert.deepEqual(named({ parts: [7 as unknown as RagdollPart] }), ['0 part'])
  const bare = named({ parts: [{ bone: 0, parent: -1 } as RagdollPart] })
  assert.ok(bare.includes('0 joint.twistAxis') && bare.includes('0 mass'), bare.join(', '))
})

/** What `JSON.parse(JSON.stringify(value))` holds of a `T` as a reader of the file types it — the
 *  editor's validator, a schema's —: a tuple a list, a literal its primitive, nothing read-only. */
type JsonCopy<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends readonly (infer U)[]
      ? JsonCopy<U>[]
      : { -readonly [K in keyof T]: JsonCopy<T[K]> }

test('an asset copied through JSON is an asset as it stands: typed so, and passing the check', () => {
  const asset: RagdollAsset = {
    parts: [part(0, -1, { role: 'pelvis' }), part(3, 0, { role: 'thigh', side: -1 })],
  }
  const copy: JsonCopy<RagdollAsset> = JSON.parse(JSON.stringify(asset))
  // No cast: a role read from a file is a string, a side a number, a vector a list (`tsc -p
  // tsconfig.tools.json` holds this line); the check, not the type, refuses a wrong one.
  const read: RagdollAsset = copy
  assert.deepEqual(checkRagdollAsset(read), [])
  assert.deepEqual(read, asset)
  const wrong: RagdollAsset = { parts: [{ ...copy.parts[0], role: 'tail', side: 2 }] }
  assert.deepEqual(named(wrong), ['0 role', '0 side'])
})

test('the runtime refuses an asset by its first problem', () => {
  assert.throws(
    () => assertRagdollAsset({ parts: [part(0, -1, { mass: 0 })] }, () => true),
    /^RangeError: A ragdoll's part 0: mass 0 is not above 0\.$/,
  )
  assert.throws(() => assertRagdollAsset({ parts: [] }, () => true), /^RangeError: A ragdoll: /)
  assert.doesNotThrow(() => assertRagdollAsset({ parts: [part(0, -1)] }, (rank) => rank === 0))
})

test("a cone's middle within its bounds, the cone it turns within a half turn of the rest pose", () => {
  const joint = (change: object) => part(0, -1, { joint: { ...part(0, -1).joint, ...change } })
  const { planeCentre: _p, normalCentre: _n, ...uncentred } = part(0, -1).joint
  assert.deepEqual(named({ parts: [part(0, -1, { joint: uncentred })] }), [], 'left out: 0')
  assert.deepEqual(named({ parts: [joint({ planeCentre: -4 })] }), ['0 joint.planeCentre'])
  assert.deepEqual(named({ parts: [joint({ normalCentre: Number.NaN })] }), [
    '0 joint.normalCentre',
  ])
  // Within its bound, but its cone of 0.5 turned 3 past π.
  const past = joint({ planeCentre: 3, planeHalfCone: 0.5, normalCentre: 2.5 })
  assert.deepEqual(named({ parts: [past] }), ['0 joint.planeCentre'])
  assert.match(checkRagdollAsset({ parts: [past] })[0].message, /past a half turn/)
})

test("a joint's soft limit: a margin and a frequency above 0, a damping from 0, each bounded", () => {
  const soft = (change: object) =>
    part(0, -1, {
      joint: { ...part(0, -1).joint, soft: { ...part(0, -1).joint.soft!, ...change } },
    })
  assert.deepEqual(named({ parts: [soft({ margin: 0, frequency: 31, damping: -1 })] }), [
    '0 joint.soft.margin',
    '0 joint.soft.frequency',
    '0 joint.soft.damping',
  ])
  const none = part(0, -1, { joint: { ...part(0, -1).joint, soft: 1 as never } })
  assert.deepEqual(named({ parts: [none] }), ['0 joint.soft'])
})

test("an asset's tuning: the table's behaviours and values alone, each a number within its bounds", () => {
  const tuned = (tuning: unknown) => ({ parts: [part(0, -1)], tuning }) as RagdollAsset
  assert.deepEqual(named(tuned({ teeter: { drop: 0.6 }, shot: { kneelTime: 0 } })), [])
  assert.deepEqual(
    named(
      tuned({
        teeter: { drop: 20, lean: '0.1', toString: 1 },
        hover: { height: 1 },
        look: null,
      }),
    ),
    [
      '-1 tuning.teeter.drop',
      '-1 tuning.teeter.lean',
      '-1 tuning.teeter.toString',
      '-1 tuning.hover',
      '-1 tuning.look',
    ],
  )
  assert.match(
    checkRagdollTuning({ teeter: { drop: 20 } })[0].message,
    /drop 20 is not from 0\.1 to 10/,
  )
  assert.deepEqual(named(tuned(7)), ['-1 tuning'])
})
