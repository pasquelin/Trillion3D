// #1521: meshes a skeleton, morph weights or waves move, and meshes whose vertices are read as floats,
// added to a world's scene while its session runs join the session in place
// (`append/webgpuAppend.ts`, `deformation/growth.ts`): the session is not opened again, and its
// image is the image of a world opened on all of them, within the bounds of the noise its feedback
// leaves (`appendCases.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { appendCases, assertApart, type Apart } from './appendCases.ts'

appendCases('appendDeformPage.ts', 'appendDeform', [
  ['a skinned geometry in a session that moves nothing', 'runSkinnedFirst'],
  ['a skinned geometry in a session that moves skinned meshes', 'runSkinned'],
  ['more skinned meshes of a batch the session holds', 'runSkinnedRows'],
  ['a morphed geometry in a session that moves nothing', 'runMorphFirst'],
  ['morphed meshes, then more of them', 'runMorph'],
  ['a mesh the waves carry in a session that moves nothing', 'runWavedFirst'],
  ['more meshes the waves carry, and another sheet', 'runWavedRows'],
  ['a translucent mesh the waves carry', 'runWavedBlended'],
  ['more translucent meshes the waves carry than the rows hold', 'runWavedBlendedRows'],
  ['a geometry read as floats', 'runFloats'],
  ['float geometries with vertex colours', 'runColours'],
  ['a float geometry with colours in a session that reads none', 'runColoursFirst'],
  ['float geometries with a second UV set', 'runSecondUv'],
  ['colours, a second UV set, then more rows', 'runColoursAndSecondUv'],
  ['a skinned, a morphed, a waved and a float geometry, one after the other', 'runAll'],
])

interface PosesResult extends PageProofResult {
  apart: Apart[]
  poses: Apart[]
  sessions: number[][]
}

test('rows of one batch posed differently draw each its own pose, stably', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'appendDeformPage.ts'),
    'appendDeform',
    'runPoses',
  )) as PosesResult
  assertSoundProof(result)
  for (const sessions of result.sessions)
    assert.deepEqual(sessions, [1, 1], 'the session was never opened again')
  // Each joined image is its fresh open's (`assertApart`), and the three poses' images lie beyond
  // those bounds from one another, pair by pair: the bounds see a row drawn in another's pose.
  for (const apart of result.apart) assertApart(apart)
  result.poses.forEach((poses, pair) =>
    assert.throws(
      () => assertApart(poses),
      { name: 'AssertionError', message: /not the same image|shifted|moved/ },
      `the poses of pair ${pair} lie beyond the bounds`,
    ),
  )
})
