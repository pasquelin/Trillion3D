// The path tracer's programs of a session that draws no copy of a model's instances pay nothing for
// them: the trace and the finish, with and without clouds, the finish with the weight of a closure
// chosen too, the shade of a hit with no graph, and the programs that hold nothing of a copy —
// accumulation, arguments, air depth, light grid, sky table — name no word of a copy. The words are
// the copies' own, each proven named by the copies' trace, so the proof follows the feature and no
// edit of the rest of a program moves it. The copies' trace is another text, which stores the copy
// words its hits carry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PT_ACCUMULATE_WGSL } from './accumulateProgram.ts'
import { PT_AIR_DEPTH_WGSL } from './airDepthWgsl.ts'
import { PT_ARGS_WGSL } from './argsProgram.ts'
import { PT_GRID_BUILD_WGSL, PT_SKY_BUILD_WGSL } from './buildPrograms.ts'
import { shadeHitProgram } from './shadeHitWgsl.ts'
import { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'
import { assertNoCopyWords } from '../../gpu/core/copyWords.fixture.ts'

const BOTH = [false, true]

/** What the copies' trace declares and calls: a placement's copy words in the scene's table
 *  (`stCopyOf`, `stCopyAt`, `sceneCopyWgsl.ts`), the hit's bit that it carries them and where they
 *  are stored past every path's record (`ptHitCopies`, `ptCopyVec`, `hitRecordWgsl.ts`). */
const COPY_WORDS = [/\bstCopyOf\b/, /\bstCopyAt\b/, /\bptHitCopies\b/, /\bptCopyVec\b/]

test('the path tracer’s programs of a session that draws no copy name no word of a copy', () => {
  const plain: Record<string, string[]> = {
    others: [
      PT_ACCUMULATE_WGSL,
      PT_ARGS_WGSL,
      PT_AIR_DEPTH_WGSL,
      PT_GRID_BUILD_WGSL,
      PT_SKY_BUILD_WGSL,
    ],
  }
  for (const on of BOTH) {
    plain[`trace, clouds ${on}`] = [ptTraceProgram(undefined, on)]
    plain[`shade, weighted ${on}`] = [shadeHitProgram(undefined, on)]
    plain[`finish, clouds ${on}`] = BOTH.map((weighted) => ptFinishProgram(undefined, on, weighted))
  }
  const copies = BOTH.map((clouds) => ptTraceProgram(undefined, clouds, true))
  assertNoCopyWords(plain, copies, COPY_WORDS)
})

test('the copies’ trace is another text, which stores the copy words its hits carry', () => {
  for (const clouds of BOTH) {
    const plain = ptTraceProgram(undefined, clouds),
      copies = ptTraceProgram(undefined, clouds, true)
    assert.notEqual(copies, plain)
    assert.match(copies, /stCopyOf\(hit\.placement\)/)
  }
})
