// #1286: a material moved into or out of the blend pass in a running WebGPU session
// (`placement/append/classMove.ts`). A green additive quad placed by a row over a red ground is
// written blended at 0.5, then opaque again, then blended again (`classMovePage.ts`). On a real
// device:
//
//  - every image between a write and the one it settles in shows the quad once: its old class until
//    the image its new records join, its new one from then on — never the ground alone (`missing`),
//    never anything else (`other`): the quad twice, the additive copy over the opaque one, is
//    brighter than either; an image no frame composed is black — targets made again that none
//    composed into yet read the display the canvas still shows (`shownDisplay`) —; the old class
//    after the new one is a flicker back — each `other` printed with its centre;
//  - no image is held empty meanwhile: the new pass's programs compile while the old one draws —
//    a held one printed by the answer it waited for (`heldOn`), beside the compiles asked late;
//  - blended, the image is the image of a session opened on the quad blended at 0.5, to the bit,
//    the first time and after the move back;
//  - opaque again, it is the first image — the session compiled opaque —, to the bit, and the
//    transparents encode what they encoded before any write: no compaction, order, front layer
//    nor draw of their own, which blended they encode;
//  - a lit glass's first move, in a session under the temporal pass whose translucency is drawn at
//    half the image, holds no image either: the translucency lighting volume's stages, the smaller
//    targets' programs and the temporal steps that read them compile while the opaque glass draws —
//    for as long as the device takes (`landedMs`), the session never saying it kept the class.
//
// Each move's images are drawn as a page draws them, until eight show the new class, within the
// time the proof gives compiles (`compilesDeadline`): a cold device compiles a move's programs in
// seconds, whatever the count of images drawn meanwhile.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/class-move.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  publishAndVerify,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

/** What one move's images were, each `other` with its centre, the held ones by their answer. */
type Moved = {
  before: number
  after: number
  missing: number
  other: number
  heldEmpty: number
  others: { image: number; centre: number[] }[]
  heldOn: Record<string, number>
  asked: { count: number; last: string | null }
}

interface Result extends PageProofResult {
  reading?: {
    intoBlend: Moved
    outOfBlend: Moved
    backIntoBlend: Moved
    held: boolean[]
    quadBlends: boolean
    blendedFromOpened: number
    opaqueFromFirst: number
    blendedAgainFromOpened: number
    transparentPasses: { first: string[]; blended: string[]; opaque: string[] }
    litReducedFirstMove: Pick<Moved, 'after' | 'heldEmpty' | 'heldOn' | 'asked'> & {
      opaque: number
      landedMs: number
      kept: unknown[]
    }
  }
}

test('a material moved into and out of the blend pass in a running session draws its quad once in every image', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'classMovePage.ts'),
    'classMove',
    'run',
  )) as Result
  publishAndVerify({ ...result, passes: result.reading })
  const reading = result.reading!
  assert.ok(reading.held.every(Boolean), `an image never held: ${reading.held}`)
  assert.ok(reading.quadBlends, 'the quad blended reads as neither the opaque quad nor the ground')
  for (const [name, moved] of Object.entries({
    into: reading.intoBlend,
    out: reading.outOfBlend,
    back: reading.backIntoBlend,
  })) {
    assert.equal(moved.after, 8, `${name}: the new class never drew`)
    assert.equal(moved.missing, 0, `${name}: an image without the quad`)
    const why = `held on ${JSON.stringify(moved.heldOn)}, asked ${JSON.stringify(moved.asked)}`
    assert.equal(
      moved.other,
      0,
      `${name}: an image with neither class, or the quad twice: ${JSON.stringify(moved.others)}; ${why}`,
    )
    assert.equal(moved.heldEmpty, 0, `${name}: an image held empty, ${why}`)
  }
  assert.equal(reading.blendedFromOpened, 0, 'blended, the image differs from a session opened so')
  assert.equal(reading.opaqueFromFirst, 0, 'opaque again, the image differs from the first')
  assert.equal(reading.blendedAgainFromOpened, 0, 'blended again, the image differs from it')
  const { first, blended, opaque } = reading.transparentPasses
  assert.ok(
    blended.some((pass) => !first.includes(pass)),
    `blended, the transparents encode no pass of their own: ${blended}`,
  )
  assert.deepEqual(opaque, first, 'opaque again, the transparents encode what they did before')
  const lit = reading.litReducedFirstMove,
    litWhy = `held on ${JSON.stringify(lit.heldOn)}, asked ${JSON.stringify(lit.asked)}`
  assert.deepEqual(lit.kept, [], `the lit glass at half size kept its class, ${litWhy}`)
  assert.equal(lit.after, 8, `the lit glass at half size never drew blended, ${litWhy}`)
  assert.equal(lit.heldEmpty, 0, `the lit glass at half size: an image held empty, ${litWhy}`)
})
