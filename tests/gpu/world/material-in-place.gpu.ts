// A value written in place that moves a drawn mesh's rows into a class the session has not
// compiled (`materialInPlacePage.ts`) holds no image while that class compiles: the box is drawn
// in every frame with the class and the record it wore — cut or whole as it was —, then, once the
// class landed, as it is now, and the settled image is a fresh open's. The device's compiles are
// made slow from the write on: every one lands `SLOW` frames after it was asked
// (`../../../packages/sdk-browser/src/materials/table/materialHold.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/world/material-in-place.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { assertApart, type Apart } from './appendCases.ts'

type Frame = { verdict: string; heldOn: string | null; box: number; compiling: number }
type Written = { before: number; frames: Frame[]; held: Frame[]; apart: Apart; sessions: number }

/** Runs `method` of the page. */
const run = async (method: string) => {
  const result = await runPageProof(
    resolve(import.meta.dirname, 'materialInPlacePage.ts'),
    'materialInPlace',
    method,
  )
  assertSoundProof(result)
  return result as PageProofResult & Written
}

/** No frame held on an answer, the box drawn as it was while its new class compiles, `after` of
 *  its pixels once the image settled, the session never opened again, and a fresh open's image. */
function assertWritten({ before, frames, held, apart, sessions }: Written, after: number) {
  console.log(JSON.stringify({ before, frames }))
  assert.ok(before > 0, 'the box is drawn before the write')
  assert.deepEqual(held, [], 'no frame held on an answer the device owes')
  const compiling = frames.filter(({ compiling: inFlight }) => inFlight > 0)
  assert.ok(compiling.length > 0, 'a class compiled over the frames')
  for (const { box } of compiling)
    assert.ok(Math.abs(box - before) <= before / 100, `drawn as it was while it compiles: ${box}`)
  assert.equal(frames.at(-1)?.compiling, 0, 'every compile landed')
  assert.ok(Math.abs(frames.at(-1)!.box - after) <= before / 100, `settled at ${after} pixels`)
  assert.equal(sessions, 1, 'the session was never opened again')
  assertApart(apart)
}

test('a cutoff written in place over a drawn box draws it whole until the masked class landed, then cuts it, no frame held', async () => {
  const written = await run('runCut')
  assertWritten(written, 0)
})

test('a cutoff taken off in place draws the box under the masked class and its cutoff until the opaque class landed, no frame held', async () => {
  const written = await run('runUncut')
  assertWritten(written, written.before)
})
