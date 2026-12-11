// Content given to a lit world and taken away again, round after round — lights of each kind, a
// sprite, a fog sphere, a cube capture, another box of a shape and material the world
// draws already —, leaves its device no larger after the last round than after the
// warm ones (`contentChurnPage.ts`): what each joins is let go once it leaves. The heap is logged.
//
//   node bench/dawn/proofs.ts tests/gpu/world/content-churn.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'

type Churned = {
  reads: { gpu: number; kept: number; held: number; modules: number; heap: number }[]
  /** The rounds past which nothing grows (`WARM`). */
  warm: number
  /** The device's bytes by label after the warm rounds, then after the last. */
  byLabel: [Record<string, number>, Record<string, number>]
}

/** The labels that hold more bytes in `last` than in `warm`, with the bytes they grew by: where a
 *  round's content was not let go. */
const grown = (warm: Record<string, number>, last: Record<string, number>) =>
  Object.entries(last)
    .map(([label, bytes]) => [label, bytes - (warm[label] ?? 0)] as const)
    .filter(([, bytes]) => bytes > 0)
    .map(([label, bytes]) => `${label} +${bytes}`)
    .join(', ')

test('content given and taken away round after round leaves the device no larger', async () => {
  const result = (await soundPageProof(
    resolve(import.meta.dirname, 'contentChurnPage.ts'),
    'contentChurn',
    'churned',
  )) as PageProofResult & Churned
  const { reads, warm, byLabel } = result
  console.log(JSON.stringify({ reads }))
  const after = reads[warm - 1],
    last = reads.at(-1)!
  const says = (key: keyof (typeof reads)[number]) =>
    `${key}: ${reads.map((read) => read[key]).join(', ')}`
  assert.ok(last.gpu <= after.gpu, `${says('gpu')}; grown: ${grown(...byLabel)}`)
  assert.ok(last.kept <= after.kept && last.held <= after.held, says('held'))
  assert.ok(last.modules <= after.modules, says('modules'))
})
