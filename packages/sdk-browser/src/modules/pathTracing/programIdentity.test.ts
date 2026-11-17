// The path tracer's programs of a session that draws no copy of a model's instances are pinned
// texts, byte for byte: the trace and the finish, with and without clouds, the finish with the
// weight of a closure chosen too, the shade of a hit with no graph, and the programs that hold
// nothing of a copy — accumulation, arguments, air depth, light grid, sky table. Each digest was
// first printed on develop by a one-off run of the same calls; a deliberate change of one of these
// texts takes a new digest. The copies' variants are other texts, which name the copies' words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../../gpu/core/textsDigest.fixture.ts'
import { PT_ACCUMULATE_WGSL } from './accumulateProgram.ts'
import { PT_AIR_DEPTH_WGSL } from './airDepthWgsl.ts'
import { PT_ARGS_WGSL } from './argsProgram.ts'
import { PT_GRID_BUILD_WGSL } from './buildPrograms.ts'
import { PT_SKY_BUILD_WGSL } from '../../lighting/skyTable/skyBuildProgram.ts'
import { shadeHitProgram } from './shadeHitWgsl.ts'
import { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'

const BOTH = [false, true]

/** The digests of the same texts, first printed on develop; the trace's and the finish's recorded again
 *  at develop ddd6f045a0, whose texts had moved since the first print, and equal at the head of the
 *  path tracing module's branch. The trace's and the finish's retaken (#1527) when the engine came to
 *  speak its own names (e088fd8213): each text built before the rename and renamed by its map is the
 *  text the tree builds now (c8361be5ac); develop still pins the earlier two. */
const PINNED = {
  trace: '9a6edaa752c04e4b588a32f8ff8e4fdf2f441b1eecd36e7527bc490269d0c82e',
  finish: '1b0e53f15b69a5f158094322f6187803ed5bd5fd85af022c93fb3f3f06e5a214',
  shade: 'eb8b77b8f11e0cfba3365fd1bd59d047842c2069c5f22948e52759fb5e08bc11',
  others: '7595bb34277d67ffe5e37f9c7514f7dbf0737e49ec97ec07dc49207db1150f97',
}

test('the path tracer’s programs of a session that draws no copy are the pinned texts', () => {
  const finishes = BOTH.flatMap((clouds) =>
    BOTH.map((weighted) => ptFinishProgram(undefined, clouds, weighted)),
  )
  const others = [
    PT_ACCUMULATE_WGSL,
    PT_ARGS_WGSL,
    PT_AIR_DEPTH_WGSL,
    PT_GRID_BUILD_WGSL,
    PT_SKY_BUILD_WGSL,
  ]
  assert.deepEqual(
    {
      trace: textsDigest(BOTH.map((clouds) => ptTraceProgram(undefined, clouds))),
      finish: textsDigest(finishes),
      shade: textsDigest(BOTH.map((weighted) => shadeHitProgram(undefined, weighted))),
      others: textsDigest(others),
    },
    PINNED,
  )
})

test('the copies’ trace is another text, which stores the copy words its hits carry', () => {
  for (const clouds of BOTH) {
    const plain = ptTraceProgram(undefined, clouds),
      copies = ptTraceProgram(undefined, clouds, true)
    assert.notEqual(copies, plain)
    assert.match(copies, /stCopyOf\(hit\.placement\)/)
    assert.doesNotMatch(plain, /stCopyOf|ptCopyVec|ptHitCopies/)
  }
  for (const weighted of BOTH)
    assert.doesNotMatch(
      ptFinishProgram(undefined, false, weighted),
      /stCopyOf|ptCopyVec|ptHitCopies/,
    )
})
