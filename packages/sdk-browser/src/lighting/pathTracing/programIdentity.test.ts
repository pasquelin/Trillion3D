// The path tracer's programs of a session that draws no copy of a model's instances are develop's
// texts, byte for byte but for the names two padding words of the records take (`withoutCopyPadding`):
// the trace and the finish, with and without clouds, the finish with the weight of a closure chosen
// too, the shade of a hit with no graph, and the programs the copies never touched — accumulation,
// arguments, air depth, light grid, sky table. Each digest is develop's, printed there by a one-off
// run of the same calls; a deliberate change of one of these texts takes a new digest.
// The copies' variants are other texts, which name the copies' words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { withoutCopyPadding } from '../../visibility/copyPadding.fixture.ts'
import { PT_ACCUMULATE_WGSL } from './accumulateProgram.ts'
import { PT_AIR_DEPTH_WGSL } from './airDepthWgsl.ts'
import { PT_ARGS_WGSL } from './argsProgram.ts'
import { PT_GRID_BUILD_WGSL, PT_SKY_BUILD_WGSL } from './buildPrograms.ts'
import { shadeHitProgram } from './shadeHitWgsl.ts'
import { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'

/** One digest of `texts`, each closed by a zero, the padding's names taken out. */
const digest = (texts: string[]) => {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(withoutCopyPadding(text)).update('\0')
  return hash.digest('hex')
}

const BOTH = [false, true]

/** Develop's digests of the same texts, printed there. */
const DEVELOP = {
  trace: 'fc2d269c1120942676cdfca072e444a8c31cbe71735af5287127cd087400ebd7',
  finish: '1775e8d7a2c94afeb607c34ec64e5de6053e35a5bf42ed8a5fbc0372170775c2',
  shade: '70e2815ff1880077fb0deb55ec8e0c517ee7fe9e63760201100b358d0b1ea903',
  others: '7595bb34277d67ffe5e37f9c7514f7dbf0737e49ec97ec07dc49207db1150f97',
}

test('the path tracer’s programs of a session that draws no copy are develop’s texts', () => {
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
      trace: digest(BOTH.map((clouds) => ptTraceProgram(undefined, clouds))),
      finish: digest(finishes),
      shade: digest(BOTH.map((weighted) => shadeHitProgram(undefined, weighted))),
      others: digest(others),
    },
    DEVELOP,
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
