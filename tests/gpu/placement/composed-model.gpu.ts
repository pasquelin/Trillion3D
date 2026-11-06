// #1521: a compiled model the session composes on the GPU — its rows the model's world times each
// mesh's —, moved, scaled or turned while it runs, a bone of it bent, draws the image of a world
// opened with the model already there, within the bounds of the noise its feedback leaves
// (`assertApart`): the same session, never opened again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { assertApart, type Apart } from '../world/appendCases.ts'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

interface Result extends PageProofResult {
  apart?: Apart
  sessions?: number[]
}

for (const [name, method] of [
  ['a dense sphere moved, scaled and turned', 'runSphere'],
  ['a skinned tube moved with its knee bent', 'runSkinned'],
  ['a crowd cut in cells moved', 'runCells'],
] as const)
  test(`${name}: its image is a world opened there's`, async () => {
    const result = (await runPageProof(
      resolve(import.meta.dirname, 'composedModelPage.ts'),
      'composedModel',
      method,
    )) as Result
    assertSoundProof(result)
    assert.deepEqual(result.sessions, [1, 1], 'one session')
    assertApart(result.apart)
  })
