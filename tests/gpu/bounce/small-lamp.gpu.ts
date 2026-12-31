// A lamp too small for the fields to keep for its size, and that no pixel of the image shows, lights the floor under it by the bounce,
// as the world opens and switched on later (`smallLampPage.ts`, #1572): its placement is flagged emissive, so the global field and the
// meshes' trace hold it and the rays meet it.
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/small-lamp.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { run } from './smallLampPage.ts'

test('a small lamp out of the image lights the floor under it by the bounce, as the world opens or switched on later', async () => {
  const { floors } = (await soundPageProof(
    resolve(import.meta.dirname, 'smallLampPage.ts'),
    'smallLamp',
    'run',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  console.log(JSON.stringify(floors))
  for (const [level, { lit, dark, switched }] of Object.entries(floors)) {
    assert.ok(lit.held && dark.held && switched.held, `${level}: the worlds hold`)
    assert.ok(dark.mean < 1, `${level}: the lamp dark, the floor is black: ${dark.mean}`)
    assert.ok(lit.mean > 4, `${level}: the lamp lights the floor: ${lit.mean}`)
    assert.ok(
      Math.abs(switched.mean - lit.mean) < lit.mean / 5,
      `${level}: switched on later, it lights as much: ${switched.mean} against ${lit.mean}`,
    )
  }
})
