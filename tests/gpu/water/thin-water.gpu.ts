// Thin water is drawn on the device a page is granted (`thinWaterPage.ts`): over an unlit floor, the water's
// pixels are the floor seen through its depth and dimmed by its absorption as the water's volume works it out
// (`thinWaterCases.ts`), the floor itself where an exclusion volume cuts the water, a blended pane's blend over the
// water where it stands — the front pass drawn with the volume in the world —, and beside a pane whose fog is laid per
// vertex. No device error, no refused pipeline, no engine warning. Every case is printed first — its pixels, what the
// devices and the console said, the stages past their device's limits and the counts of the water's, the front's and
// the object shadow's stages, when its world was ready, drew its first frame and held its image (`ms`), each step of its
// loading (`steps`) and its programs' compiles (`programs`) —, then held to its expectations. On the profile `TRILLION3D_PROOF_PROFILE` names
// (`tests/kit/device/proofProfile.ts`): the GPU's own by default, WebGPU's default limits with `mobile`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { PROOF_PROFILE } from '../../kit/device/proofProfile.ts'
import { TRANSPARENT_FRONT_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { CASES, EXPECTED, TOLERANCE } from './thinWaterCases.ts'
import type { CaseReading } from './thinWaterPage.ts'

interface Result extends PageProofResult {
  cases?: CaseReading[]
}

/** What `reading` fails of its case's expectations, one line each; none where it holds them all. */
function failuresOf(reading: CaseReading) {
  const kase = CASES.find((c) => c.name === reading.name)!
  const failures: string[] = []
  const said = (what: string, list: readonly unknown[]) => {
    if (list.length) failures.push(`${reading.name}: ${what} ${JSON.stringify(list)}`)
  }
  if (reading.failed) failures.push(`${reading.name}: no image: ${reading.failed}`)
  said('device errors', reading.errors)
  said('console warnings and errors', reading.said)
  said('stages past their device', reading.pastLimits)
  const near = (part: 'left' | 'centre' | 'right', want: readonly number[], what: string) => {
    const got = reading[part]
    if (!got || got.some((value, i) => Math.abs(value - want[i]) > TOLERANCE))
      failures.push(
        `${reading.name}: the ${part} pixel ${JSON.stringify(got)} is not ${what} ${want}`,
      )
  }
  near('left', EXPECTED.water, 'the water')
  near('centre', kase.pane === 'none' ? EXPECTED.water : EXPECTED.pane, 'the pane or the water')
  near('right', kase.volume ? EXPECTED.floor : EXPECTED.water, 'the cut floor or the water')
  if (kase.fold && !reading.passes.includes(TRANSPARENT_FRONT_PASS))
    failures.push(`${reading.name}: no front pass was encoded (${reading.passes.join(', ')})`)
  return failures
}

test('thin water draws over its floor, cut by an exclusion volume, under a pane and beside a pane fogged per vertex', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'thinWaterPage.ts'),
    'thinWater',
    'run',
  )) as Result
  console.log(
    JSON.stringify(
      {
        profile: PROOF_PROFILE.name,
        expected: EXPECTED,
        cases: result.cases,
        errors: result.errors,
      },
      null,
      2,
    ),
  )
  assert.equal(result.unavailable ?? null, null, String(result.unavailable))
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.errors, [])
  const cases = result.cases ?? []
  assert.deepEqual(
    cases.map((c) => c.name),
    CASES.map((c) => c.name),
  )
  assert.deepEqual(cases.flatMap(failuresOf), [])
})
