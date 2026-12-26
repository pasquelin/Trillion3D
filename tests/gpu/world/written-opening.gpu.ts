// A world written before every image from its opening on shows its first image (`writtenOpeningPage.ts`), as one nothing writes
// does (#1822): the clock of a water's graph ages the records of the clusters, which the opening once waited for, for
// ever. Ten openings of each write. No device error.
//
//   node bench/dawn/proofs.ts tests/gpu/world/written-opening.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import type { Opened } from './writtenOpeningPage.ts'

interface Result extends PageProofResult {
  opened?: Opened[]
  /** The device errors told after the last opening. */
  late?: string[]
}

test('a world written before every image shows its first image, as one that nothing writes', async () => {
  const { opened = [], late } = (await soundPageProof(
    resolve(import.meta.dirname, 'writtenOpeningPage.ts'),
    'writtenOpening',
    'run',
  )) as Result
  console.log(opened.map(({ write, shown, images }) => `${write} ${shown} ${images}`).join('\n'))
  assert.deepEqual(
    opened.filter(({ shown, failed, errors }) => !shown || failed || errors.length),
    [],
  )
  assert.equal(opened.length, 50)
  assert.deepEqual(late, [])
})
