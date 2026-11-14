// Content that joins a world's session and leaves it again and again (`rankChurnPage.ts`) leaves the
// session no larger and its image whole: a transparent box given forty graphs in turn holds no more
// device bytes nor pipelines after the last than over its eighth to sixteenth edits — what each edit
// joined let go once it left, the session's ranks let go with it at the next cut made beside
// (`../../../packages/sdk-browser/src/placement/ranks/compactSession.ts`) —; a model spawned and
// removed thirty times leaves the image of a world that never had it, and spawned once more draws
// as a world opened on it, within the bounds of the noise its feedback leaves (`appendCases.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/world/rank-churn.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { assertApart, type Apart } from './appendCases.ts'

const PAGE = resolve(import.meta.dirname, 'rankChurnPage.ts')

type Read = { gpu: number; kept: number; held: number }

test('a transparent box given forty graphs in turn holds no more device bytes nor pipelines after the last than over its eighth to sixteenth edits', async () => {
  const result = (await runPageProof(PAGE, 'rankChurn', 'runGraphEdits')) as PageProofResult & {
    reads: Read[]
  }
  assertSoundProof(result)
  const { reads } = result
  console.log(JSON.stringify({ reads }))
  const warm = reads.slice(7, 16),
    last = reads.at(-1)!
  /** The most `key` read over the eighth to the sixteenth edits. */
  const most = (key: keyof Read) => warm.reduce((top, read) => Math.max(top, read[key]), 0)
  const says = (key: keyof Read) => `${key}: ${reads.map((read) => read[key]).join(', ')}`
  assert.equal(reads.length, 40, 'every edit read')
  assert.ok(last.gpu <= most('gpu'), says('gpu'))
  assert.ok(last.held <= most('held'), says('held'))
})

test('a model spawned and removed thirty times leaves the image of a fresh scene, and spawned again draws as one', async () => {
  const result = (await runPageProof(PAGE, 'rankChurn', 'runModelWaves')) as PageProofResult & {
    apart?: { bare: Apart; full: Apart }
    sessions?: number
  }
  assertSoundProof(result)
  console.log(JSON.stringify({ sessions: result.sessions }))
  assertApart(result.apart?.bare)
  assertApart(result.apart?.full)
  assert.equal(result.sessions, 1, 'the session was never opened again')
})
