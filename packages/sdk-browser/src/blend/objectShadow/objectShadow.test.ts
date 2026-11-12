// The translucent object shadows' depth pass (`objectShadow/`): the stage's text, and the matrix a subject draws with.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { checkStageLimits } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { blendObjectShadowShader } from './objectShadowWgsl.ts'
import { objectShadowClipMatrix } from './objectShadowClip.ts'
import { objectShadowDrawLayout } from './objectShadowStage.ts'
import { startObjectShadowStage } from './objectShadowDraw.ts'
import { radianceMarkBlendLayout } from '../radianceMarkStage.ts'
import type { ObjectShadowProjection } from '../../lighting/shadows/perObject/objectShadowSetup.ts'

installGpuGlobals()

test('the stage writes two targets of the Fourier series, the vertex stage lays the subject range out by its frame', () => {
  const code = blendObjectShadowShader()
  assert.match(code, /@location\(0\) cosines/)
  assert.match(code, /@location\(1\) sines/)
  assert.match(code, /-2\.0\*log\(max\(1\.0-density,0\.00001\)\)/)
  assert.match(code, /out\.position=vec4f\(osClip\.xy,0\.5\*osClip\.w,osClip\.w\)/)
  assert.ok(!/osObjects/.test(code))
  assert.ok(!/unreal|epic/i.test(code))
})

test('a subject draws under the pre-translation and the centimetre scale of its frame', () => {
  const inner = new Float64Array(16).map((_, i) => i + 1)
  const p = {
    translatedWorldToClipInner: inner,
    preShadowTranslation: [10, 20, 30],
  } as unknown as ObjectShadowProjection
  const out = new Float32Array(16)
  objectShadowClipMatrix(p, out)
  assert.equal(out[0], 100)
  assert.equal(out[4], 500)
  // The translation column: the frame's last row plus the pre-translation through its first three.
  assert.equal(out[12], 13 + 10 * 1 + 20 * 5 + 30 * 9)
  assert.equal(out[15], 16 + 10 * 4 + 20 * 8 + 30 * 12)
})

test("the stage fits the limits with the mark stage's items layout", () => {
  const recording = { createBindGroupLayout: (d: object) => d } as unknown as GPUDevice
  checkStageLimits('the object shadow depth stage', [
    radianceMarkBlendLayout(recording),
    objectShadowDrawLayout(recording),
  ])
})

test('the depth stage of the object shadows is started ahead where the programs cast them and the scene holds a transparent, never held', async () => {
  let started = 0,
    asked = 0
  const stage = { start: () => void started++, ask: () => void asked++ }
  // The stand-ins the test changes, held as plain values: the runtime's types read the variant as
  // read-only and a transparent as a whole item, of which the stage reads only the count.
  const world = { objectShadow: false },
    blendGpu: object[] = []
  const rt = {
    vis: { blendPipelines: { world, objectShadow: stage } },
    blendState: { blendGpu, retiredItems: 0 },
  } as unknown as Parameters<typeof startObjectShadowStage>[0]
  startObjectShadowStage(rt)
  world.objectShadow = true
  startObjectShadowStage(rt)
  assert.equal(started, 0, 'no volumetric caster, or no transparent: none')
  blendGpu.push({})
  startObjectShadowStage(rt)
  assert.deepEqual(
    [started, asked],
    [1, 0],
    'started before a subject comes into view, never asked',
  )
})
