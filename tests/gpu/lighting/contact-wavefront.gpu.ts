// The wavefront contact shadow (`contactShadowMethod` 1) runs on a real GPU (`contactWavefrontPage.ts`): its kernel compiles in the
// three intensity modes, and the engine's encoder binds each over the views the frame hands it — the scene's depth, the flags as a 2D
// view of the words, a layer of the image's array — with no validation error, and writes every texel of the light's rectangle, a
// flat lit surface 1 at each: the frame clears no layer first. The flags bound as an array lost the device here.
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/contact-wavefront.gpu.ts
//
// Mutants (not run), red here, in packages/sdk-browser/src/lighting/contactShadow/bendWgsl.ts:
//   sed -E -i '' 's/var bendFlags:texture_2d<u32>;/var bendFlags:texture_2d_array<u32>;/' <file>
//   sed -E -i '' 's/ if\(shown\)\{textureStore\(/ if(false){textureStore(/' <file>
//   sed -E -i '' 's/let chunks=workgroupUniformLoad\(&bendChunks\);/let chunks=atomicLoad(\&bendSteps);/' <file>
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

type Run = Awaited<ReturnType<typeof import('./contactWavefrontPage.ts').run>>
let run: Run
before(async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'contactWavefrontPage.ts'),
    'contactWavefrontPage',
  )) as typeof import('./contactWavefrontPage.ts')
  const pageErrors: string[] = []
  run = await runOnDawn(page.run, undefined, pageErrors)
  assert.deepEqual(pageErrors, [])
})

test('the wavefront kernels compile in the three modes, run on the views the frame binds and write every texel', () => {
  assert.ok(!('unavailable' in run), 'WebGPU must be available')
  if ('unavailable' in run) return
  assert.deepEqual(run.compiled, [true, true, true], 'each mode compiles')
  assert.deepEqual(run.encoded, [true, true, true], 'each mode is encoded')
  assert.equal(run.validation, '', 'no bind group or dispatch is refused')
  assert.deepEqual(run.errors, [])
  assert.deepEqual(run.wrong, [0, 0, 0], 'every texel written, the flat surface lit')
})
