import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { job, validate } from '../llm/compilerOptionsSchema.fixture.ts'
import { jobOptionFields, jobOptionFlags } from './jobOptions.ts'
import { ragdollJob } from './ragdollOptions.ts'
import { RAGDOLL_RULES, type RagdollOption } from './ragdollAbi.ts'

/** What the job puts in its `ragdoll` field for `option`, none when it names nothing. */
const wire = (option: RagdollOption | null | undefined) =>
  ragdollJob.fields({ ragdoll: option }).ragdoll

test('a job fits the ragdoll with every default unless it turns it off or tunes it', () => {
  // The defaults are what the compiler fits unasked: written nowhere, the cache key kept.
  for (const option of [undefined, null, true]) assert.equal(wire(option), undefined)
  assert.deepEqual(jobOptionFields({ ragdoll: true }), {})
  assert.equal(wire(false), false)
  assert.deepEqual(jobOptionFlags({ ragdoll: false }), ['--ragdoll=false'])
  const tuned = { minBoneSize: 0.1, vertexWeight: 'any', bodyForAll: true, mass: 90 } as const
  assert.deepEqual(wire(tuned), tuned)
  assert.deepEqual(wire({ minVertices: null } as never), {}, 'a setting left null is its default')
  for (const option of [true, false, {}, tuned])
    assert.equal(validate({ ...job, ragdoll: option }), true, JSON.stringify(option))
})

test('ragdoll settings that do not read are refused by name, schema and resolver alike', () => {
  for (const [option, words] of [
    [3, /ragdoll: must be true, false or an object of settings/],
    [{ minBoneSize: -1 }, /minBoneSize/],
    [{ minVertices: 0.5 }, /minVertices/],
    [{ vertexWeight: 'most' }, /vertexWeight/],
    [{ bodyForAll: 'yes' }, /bodyForAll/],
    [{ radiusPercentile: 0.2 }, /radiusPercentile/],
  ] as const) {
    assert.throws(() => wire(option as never), words, JSON.stringify(option))
    assert.equal(validate({ ...job, ragdoll: option }), false, JSON.stringify(option))
  }
  // A field it does not know is refused by the resolver and the compiler, as every option's.
  assert.throws(() => wire({ bones: 2 } as never), /ragdoll has no field bones/)
})

test('ragdoll settings that make no body are refused by name, as the compiler refuses them', () => {
  for (const [option, words] of [
    [
      { massShares: [0.5, 0.08, 0.03, 0.02, 0, 0.1, 0.05, 0.02] },
      /massShares must each be above 0/,
    ],
    [{ thighLimits: [10, 0, -30, 45, -40, 40] }, /thighLimits must hold each least at most/],
    [{ tailLimits: [-30, 30, -30, 30, 10, -10] }, /tailLimits must hold each least at most/],
  ] as const)
    assert.throws(() => wire(option as never), words, JSON.stringify(option))
  // A locked turn, its least its most, is a range of motion as any other.
  const locked = { handLimits: [-75, 75, 0, 0, -5, 5] }
  assert.deepEqual(wire(locked), locked)
})

test('the job contract points to the ragdoll rules and copies none of their defaults', () => {
  const source = readFileSync(new URL('./compilerJob.ts', import.meta.url), 'utf8')
  const doc = /\/\*\*(?:(?!\*\/)[^])*\*\/\s*ragdoll\?:/.exec(source)![0]
  assert.match(doc, /RAGDOLL_RULES/)
  for (const rule of Object.values(RAGDOLL_RULES))
    if (rule.kind === 'float' || rule.kind === 'int')
      assert.equal(doc.includes(`(${rule.default})`), false, `${rule.field} default copied`)
})
