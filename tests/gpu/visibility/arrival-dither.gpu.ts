// The dither of a row that arrives (`loadingDither`, `visibility/arrival.ts`) compiles on the
// machine's device: the camera's hardware raster and software raster that cut a stamped row
// (`arrivalKept`), with and without the 64-bit word, and cutting at the view's plane; the shadow
// raster that keeps it whole; and the decode that makes it a cutout row, plain and with copies. The
// Node gate parses the texts with naga, which reads no 64-bit atomics; here the GPU's own WGSL
// compiler reads them all.
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/arrival-dither.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { ENGINE_SHADERS } from '../../../packages/sdk-browser/src/gpu/core/engineShaders.fixture.ts'
import { decodeSource } from '../../../packages/sdk-browser/src/visibility/decode/decodeWgsl.ts'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { NamedText } from '../../kit/device/webgpuDevice.ts'

/** The camera's texts that cut a stamped row, and those that keep it whole or make it a cutout row. */
const CUTTING = [
  'VIS_MASKED',
  'VIS_MASKED_WIDE',
  'VIS_MASKED_CLIP_PIXEL',
  'RASTER_MASKED',
  'RASTER_MASKED_WIDE',
]
const KEEPING = ['PAGED_SHADOW_RENDER_RASTER_MASKED', 'PAGED_SHADOW_RENDER_SOFTWARE_MASKED']

test('every text that reads a row’s arrival stamp compiles on the GPU', async () => {
  const texts: NamedText[] = [
    ...[...CUTTING, ...KEEPING].map((name) => {
      const code = ENGINE_SHADERS[name]
      assert.ok(code, `${name} is an engine text`)
      return { name, code }
    }),
    { name: 'DECODE', code: decodeSource() },
    { name: 'DECODE_COPIES', code: decodeSource(true) },
  ]
  for (const name of CUTTING)
    assert.ok(ENGINE_SHADERS[name]!.includes('arrivalKept(page.marks,pixel)'), `${name} cuts it`)
  const page = (await loadPage(
    resolve(import.meta.dirname, 'arrivalDitherPage.ts'),
    'arrivalDither',
  )) as typeof import('./arrivalDitherPage.ts')
  const { adapter, verdicts, uncaptured } = await runOnDawn(page.compileArrivalTexts, texts)
  assert.equal(verdicts.length, texts.length)
  assert.deepEqual(
    verdicts.filter(({ errors }) => errors.length),
    [],
  )
  assert.deepEqual(uncaptured, [])
  console.log(JSON.stringify({ adapter, verdicts: verdicts.length }))
})
