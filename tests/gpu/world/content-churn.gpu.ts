// Content given to a lit world and taken away again, round after round — lights of each kind, a
// sprite, a fog sphere, a cube capture, another box of a shape and material the world
// draws already — (`contentChurnPage.ts`): the roots each round lets go keep their ranks until a
// compaction of the session's ranks lets them go (`compactionDue`), so its device's bytes climb
// between two compactions and fall back after each. A compaction made as a round's content
// leaves packs the roots that stay alone; one made as it joins packs its root too, one more held once
// it left (`left`): the two hold the device on two plateaus, a root's records apart. The rounds pass
// two compactions alike at least, and after each compaction the device holds no more than after the
// first alike: what each round joins is let go once it leaves, bounded by the rule. Its pipelines kept and held and its modules after the last
// round, no more than after the first compaction. The heap is logged, and what grew by label.
//
// `TRILLION3D_COMPACTION_RULES=16,32,64,8x0.5` draws the same rounds once a rule (`compactionRule`:
// `<least let go>` or `<least let go>x<per root kept>`), the engine's put back after, and prints
// each rule's weight (`weighed`): the device's peak and plateaus, the compactions per hundred
// rounds, the main thread's time a round, the slowest frame of a round that compacted.
//
//   node bench/dawn/proofs.ts tests/gpu/world/content-churn.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { churned, Read, rules } from './contentChurnPage.ts'
import { weighed } from './contentChurnMeasure.ts'

const PAGE = resolve(import.meta.dirname, 'contentChurnPage.ts')
type Churned = Awaited<ReturnType<typeof churned>>

/** The labels that hold more bytes in `last` than in `first`, with the bytes they grew by. */
const grown = (first: Record<string, number> = {}, last: Record<string, number> = {}) =>
  Object.entries(last)
    .map(([label, bytes]) => [label, bytes - (first[label] ?? 0)] as const)
    .filter(([, bytes]) => bytes > 0)
    .map(([label, bytes]) => `${label} +${bytes}`)
    .join(', ')

test('content given and taken away round after round holds the device on one plateau after each compaction', async () => {
  const { reads, byLabel } = (await soundPageProof(
    PAGE,
    'contentChurn',
    'churned',
  )) as PageProofResult & Churned
  const compacted = reads.filter((read) => read.compactions > 0)
  const says = (key: keyof Read) => `${key}: ${reads.map((read) => read[key]).join(', ')}`
  console.log(JSON.stringify({ weight: weighed(reads), reads }))
  /** The first compaction after which the ranks hold as many roots let go. */
  const alike = (read: Read) => compacted.find(({ left }) => left === read.left)!
  assert.ok(
    compacted.some((read) => alike(read) !== read),
    `${reads.length} rounds compacted ${compacted.length} times, no two alike: ${says('left')}`,
  )
  const first = compacted[0]!,
    last = reads.at(-1)!
  // Each plateau against the first alike, what grew named from that one's labels to its own.
  compacted.forEach((plateau, k) =>
    assert.ok(
      plateau.gpu <= alike(plateau).gpu,
      `${says('gpu')}; ${says('left')}; grown at compaction ${k + 1}: ${grown(byLabel[compacted.indexOf(alike(plateau))], byLabel[k])}`,
    ),
  )
  assert.ok(last.kept <= first.kept && last.held <= first.held, says('held'))
  assert.ok(last.modules <= first.modules, says('modules'))
})

test(
  'each compaction rule asked weighs its memory against its frames',
  { skip: !process.env.TRILLION3D_COMPACTION_RULES },
  async () => {
    const { drawn } = (await soundPageProof(PAGE, 'contentChurn', 'rules')) as PageProofResult &
      Awaited<ReturnType<typeof rules>>
    const table = Object.fromEntries(
      Object.entries(drawn).map(([name, { reads, rule }]) => [name, { rule, ...weighed(reads) }]),
    )
    console.log(JSON.stringify({ rules: table }))
    assert.ok(Object.keys(table).length > 0, 'no rule drawn')
  },
)
