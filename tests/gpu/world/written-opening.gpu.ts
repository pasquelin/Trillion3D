// A world written before every image from its opening on shows its first image (`writtenOpeningPage.ts`), as one nothing writes
// does (#1822): a colour written ages the records of its clusters, which the opening once waited for, for ever. Ten
// openings of each. No device error.
//
//   node bench/dawn/proofs.ts tests/gpu/world/written-opening.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import type { Opened } from './writtenOpeningPage.ts'

interface Result extends PageProofResult {
  opened?: Opened[]
}

test('a world written before every image shows its first image, as one that nothing writes', async () => {
  const { opened = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'writtenOpeningPage.ts'),
    'writtenOpening',
    'run',
  )) as Result
  console.log(opened.map(({ write, shown, images }) => `${write} ${shown} ${images}`).join('\n'))
  assert.equal(opened.length, 30)
  assert.deepEqual(
    opened.filter(({ shown, failed, errors }) => !shown || failed || errors.length),
    [],
  )
})
