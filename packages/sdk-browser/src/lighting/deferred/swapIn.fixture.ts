// The steps of a swap-in proof (`compileLedger.ts`), shared by the tests of every program swapped in
// after the session's first image and waited for before it: each test keeps its own subject — what
// its image draws compiling, and once landed —, these the ledger's and the gate's part.
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { pipelinesCompiling, swapsSettled } from './compileLedger.ts'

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
