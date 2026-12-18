// The steps of a swap-in proof (`compileLedger.ts`), shared by the tests of every program swapped in
// after the session's first image and waited for before it: each test keeps its own subject — what
// its image draws compiling, and once landed —, these the ledger's and the gate's part, and the
// landing of a gated device's compiles until what a test waits for holds (`landUntil`), and what a
// pass gives once the pipelines it asks compiled (`compiledThen`).
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { pipelinesCompiling, pipelinesSettled, swapsSettled } from './compileLedger.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'

/** Lands the compiles asked so far (`land`, a gated device's) until `done` holds, at most `tries`
 *  times: a program compiled in several rounds lands in as many. */
export const landUntil = (land: () => Promise<unknown>, done: () => unknown, tries = 5) =>
  stepUntil(done, tries, land)

/** Lands the compiles asked so far until none is left compiling on `device` (`landUntil`). */
export const landCompiled = (land: () => Promise<unknown>, device: GPUDevice, tries?: number) =>
  landUntil(land, () => !pipelinesCompiling(device), tries)

/** What `attempt` gives once the pipelines it asks of `device` compiled: tried `tries` times at
 *  most, the compiles settled and a turn of the event loop let go before each try but the first;
 *  a failure saying `what` never compiled where no try gave anything. */
export async function compiledThen<T>(
  device: GPUDevice,
  what: string,
  tries: number,
  attempt: () => T | undefined,
) {
  for (let round = 0; round < tries; round++) {
    if (round > 0) {
      await pipelinesSettled(device)
      await turns(1)
    }
    const got = attempt()
    if (got) return got
  }
  return assert.fail(`${what} never compiled`)
}

/** A program still compiling asked again by the next image: drawn without it again (`drawn` what
 *  that image's ask gave, `without` what an image without it gives), and still no frame waits. */
export function askedAgain(device: GPUDevice, drawn: unknown, without: unknown) {
  assert.equal(drawn, without, 'asked again by the next image: drawn without it')
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
}

/**
 * A program asked after the session's first image (`noteFirstImage`), the image drawn without it:
 * no frame waits for it, a page's read does (`swapsSettled`, handed to `landing`); once `landing`
 * has landed it, its landing has drawn the view again — told the gate as programs landed, `count`
 * times where given, at least once otherwise — and nothing is left for a read to wait for.
 */
export async function swappedAfterFirstImage(
  device: GPUDevice,
  told: readonly number[],
  landing: (read: Promise<undefined>) => Promise<unknown>,
  count?: number,
) {
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for it")
  await landing(read)
  if (count === undefined) {
    assert.ok(told.length > 0, 'its landing draws the view again')
    assert.ok(
      told.every((cause) => cause === CAUSE.programLanded),
      'told as programs landed',
    )
  } else
    assert.deepEqual(
      told,
      Array.from({ length: count }, () => CAUSE.programLanded),
      'each landing draws the view again, once',
    )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
}

/** A program asked before the session's first image: that image is built with it, so once
 *  `landing` has landed it no frame waits and no image drew without it — nothing told the gate. */
export async function firstImageWaits(
  device: GPUDevice,
  told: readonly number[],
  landing: () => Promise<unknown>,
) {
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with it')
  await landing()
  assert.equal(pipelinesCompiling(device), false, 'landed: no frame waits')
  assert.equal(told.length, 0, 'no image drew without it: nothing to draw again')
}
