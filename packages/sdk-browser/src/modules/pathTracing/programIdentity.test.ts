// The path tracer's programs of a session that draws no copy of a model's instances pay nothing for
// them: the trace and the finish, with and without clouds, the finish with the weight of a closure
// chosen too, the shade of a hit with no graph, and the programs that hold nothing of a copy —
// accumulation, arguments, air depth, light grid, sky table — read no copy, and the trace binds
// what its copies' twin binds. What reads a copy is derived (`copyWords.fixture.ts`): the hit
// record's copy fields (its plain struct and its copies' struct), the addresses of a copy's words
// in the scene trace's table and past every path's hit (`stCopyAt`, `ptCopyVec`), and every
// function that reads them, so the proof follows the feature and no edit of the rest of a program
// moves it. The copies' trace is another text, which stores the copy words its hits carry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PT_ACCUMULATE_WGSL } from './accumulateProgram.ts'
import { PT_AIR_DEPTH_WGSL } from './airDepthWgsl.ts'
import { PT_ARGS_WGSL } from './argsProgram.ts'
import { PT_GRID_BUILD_WGSL } from './buildPrograms.ts'
import { PT_SKY_BUILD_WGSL } from '../../lighting/skyTable/skyBuildProgram.ts'
import { shadeHitProgram } from './shadeHitWgsl.ts'
import { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'
import { assertCopyBindings, assertNoCopyWords } from '../../gpu/core/copyWords.fixture.ts'
import {
  PT_COPY_HIT_WGSL,
  PT_COPY_VEC_WGSL,
  PT_HIT_COPY_FIELDS,
  PT_HIT_WGSL,
} from './hitRecordWgsl.ts'
import { SCENE_COPY_AT_WGSL } from '../../lighting/rays/sceneTrace/sceneCopyWgsl.ts'

const BOTH = [false, true]

/** What declares a copy in the path tracer's programs: the hit record's two structs, and where a
 *  copy's words lie in the scene trace's table and past every path's hit. */
const COPY_DECLARATIONS = {
  records: [{ plain: PT_HIT_WGSL.text, copies: PT_COPY_HIT_WGSL.text, fields: PT_HIT_COPY_FIELDS }],
  doors: [SCENE_COPY_AT_WGSL.name, PT_COPY_VEC_WGSL.name],
}

test('the path tracer’s programs of a session that draws no copy read no copy', () => {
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
  assertNoCopyWords(plain, copies, COPY_DECLARATIONS)
})

test('the trace binds what its copies’ twin binds, the same types: its layouts are one', () => {
  assertCopyBindings(
    BOTH.map(
      (clouds) =>
        [ptTraceProgram(undefined, clouds), ptTraceProgram(undefined, clouds, true)] as const,
    ),
  )
})

test('the copies’ trace is another text, which stores the copy words its hits carry', () => {
  for (const clouds of BOTH) {
    const plain = ptTraceProgram(undefined, clouds),
      copies = ptTraceProgram(undefined, clouds, true)
    assert.notEqual(copies, plain)
    assert.match(copies, /stCopyOf\(hit\.placement\)/)
  }
})
