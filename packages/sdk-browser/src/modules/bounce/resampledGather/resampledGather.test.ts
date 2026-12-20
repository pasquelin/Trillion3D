// The resampled gather: its programs are modules a device takes, and carry the steps of the passes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { VECTOR_CODEC_WGSL } from '../../../post/taa/velocityWgsl.ts'
import { imageEntries, imageProgram, IMAGE_ENTRIES } from './imageWgsl.ts'
import { PARAM_SLOT, PARAM_SLOT_BYTES, RESERVOIR_PARAMS } from './params.ts'
import { RESAMPLE_ENTRIES, resampleEntries, resampleProgram } from './resampleWgsl.ts'
import { RESERVOIR_TRACE_ENTRY, reservoirTraceProgram } from './traceWgsl.ts'
import { RESERVOIR_BINDINGS, RESERVOIR_PAST_WGSL } from './commonWgsl.ts'
import { GOLDEN_ANGLE } from '../../../../../math/src/wgsl/constants.ts'
import { near } from '../../../../../math/src/float/near.fixture.ts'

type Vec2 = [number, number]
const SIZE: Vec2 = [64, 32]
const close = (a: readonly number[], b: readonly number[], what: string) => near(a, b, what, 5e-3)

/** Where `rsPast` puts the surface at the world point (1, 0.5, 2), seen at the pixel `S`, over the vector texel `texel`, under the
 *  jitters `jitter` (this image's, then the last's, which the last view-projection carries: looking down +z, a point's clip `w` its depth). */
function stood(texel: number[], jitter: number[], S: Vec2) {
  const { rsPast } = shaderRun<{ rsPast: (P: number[], S: Vec2, z: number) => { pixel: Vec2 } }>(
    RESERVOIR_PAST_WGSL,
    ['rsPast'],
    {
      reflectionView: {
        radianceViewProj: new Mat([1, 0, 0, 0, 0, 1, 0, 0, jitter[2], jitter[3], 1, 1, 0, 0, 0, 0]),
        radiance: [SIZE[0], SIZE[1], 0, 1],
        jitter,
      },
      view: { viewport: [SIZE[0], SIZE[1], 0, 0] },
      sceneVectors: {},
      textureDimensions: () => SIZE,
      textureLoad: () => texel,
    },
  )
  return rsPast([1, 0.5, 2], S, 0.4).pixel
}

test('a slot of parameters is the 256 bytes of a dynamic offset', () => {
  assert.equal(RESERVOIR_PARAMS.words * 4, PARAM_SLOT_BYTES)
  assert.ok(PARAM_SLOT.count > PARAM_SLOT.bilateral)
})

test('the ray kernel is a module a device takes, validating the last reservoirs with its weights', () => {
  const code = reservoirTraceProgram()
  assertProgramAssembles(code, undefined, RESERVOIR_TRACE_ENTRY)
  assert.match(code, /h\.m\*=clamp\(old\/max\(now,1e-6\),0\.03,1\.0\);/)
  assert.match(code, /h\.w\*=clamp\(old\/max\(now,1e-6\)\*10\.0,0\.01,1\.0\);/)
  assert.match(code, /r\.w=r\.wSum\/max\(r\.m\*aim,0\.00001\);/)
  assert.match(code, /h\.s\.radiance=t\.radiance\/rs\.exposure\.y;/)
})

test('the resampling kernels merge the nine temporal neighbours once and the spiral of spatial ones', () => {
  const code = resampleProgram()
  for (const entry of Object.values(RESAMPLE_ENTRIES))
    assertProgramAssembles(code, undefined, entry)
  assert.match(code, /h\.m=min\(h\.m,20\.0\);/)
  // The spiral turns by the golden angle the math library declares (`wgsl/constants.ts`).
  assert.match(code, /let angle=\(f32\(i\)\+noise\+0\.3\*rs\.spatial\.w\)\*GOLDEN_ANGLE;/)
  assert.ok(code.includes(GOLDEN_ANGLE.text), 'the golden angle is declared')
  assert.match(code, /if\(j>10\.0\|\|j<0\.1\)\{j=0\.0;\}/)
  assert.deepEqual(
    resampleEntries().map((e) => e.binding),
    [
      RESERVOIR_BINDINGS.params,
      RESERVOIR_BINDINGS.blue,
      RESERVOIR_BINDINGS.poolA,
      RESERVOIR_BINDINGS.poolB,
      RESERVOIR_BINDINGS.normals,
      RESERVOIR_BINDINGS.vectors,
    ],
  )
})

test('the pixel kernels upsample by the three methods, accumulate over the disocclusion test of four texels and filter bilaterally', () => {
  const code = imageProgram()
  for (const entry of Object.values(IMAGE_ENTRIES)) assertProgramAssembles(code, undefined, entry)
  assert.match(code, /exp2\(-100000\.0\*relative\*relative\)/)
  assert.match(code, /let alpha=1\.0\/\(1\.0\+newFrames\);/)
  assert.match(code, /historyWeight=select\(0\.0,0\.9,onscreen\)/)
  assert.match(code, /if\(radius>=0\.5&&variance>0\.04\)/)
  assert.equal(new Set(imageEntries().map((e) => e.binding)).size, imageEntries().length)
})

test('the reservoir programs name nothing by a WGSL reserved word and hold no product name', () => {
  // no WGSL reserved word names anything in the reservoir programs
  {
    const reserved =
      /\b(?:let|var|fn)\s+(target|set|from|ref|match|meta|pass|patch|mod|of|filter|common|shared|smooth)\b/
    for (const code of [reservoirTraceProgram(), resampleProgram(), imageProgram()])
      assert.doesNotMatch(code, reserved)
  }
  // the reservoir programs hold no product name
  {
    for (const code of [reservoirTraceProgram(), resampleProgram(), imageProgram()])
      assert.doesNotMatch(code, /unreal|epic|lumen|nanite|substrate|megalights|restir/i)
  }
})

test('the occlusion trace is a fraction of half the screen’s height with a tolerance in the view’s depth, and the GGX lobe and the untonemap hold off a zero', () => {
  const resample = resampleProgram()
  assert.match(resample, /let len=rs\.spatial\.y\*rsScreenHeight\(r\.depth\);/)
  assert.match(resample, /let halfHeight=reflectionView\.slab\.x\*0\.5\*view\.viewport\.y;/)
  assert.match(resample, /reflectionView\.slab\.z\/reflectionView\.slab\.x\*len/)
  const image = imageProgram()
  assert.match(image, /let held=max\(rough,0\.01\);\s*let alpha=held\*held;\s*let a2=alpha\*alpha;/)
  assert.match(image, /c\/max\(1\.0-rsLuma\(c\),0\.000001\)/)
})

test('a reservoir’s surface is read in the last image at the pixel it is seen at, whatever the jitter of either image, as a screen hit is', () => {
  // The point at the device position (0.5, 0.25) unjittered: the last image, drawn with the jitter (0.03, 0.04), put it at
  // (0.53, 0.29); this one, with (0.02, -0.01), at (0.52, 0.24), the pixel it is seen at.
  const jitter = [0.02, -0.01, 0.03, 0.04]
  const seen: Vec2 = [(0.52 * 0.5 + 0.5) * SIZE[0], (0.5 - 0.24 * 0.5) * SIZE[1]]
  close(stood([0, 0, 0, 0], jitter, seen), seen, 'still')
  // A surface that moves by itself, at that pixel less its vector.
  const moving: Vec2 = [0.125, -0.0625]
  const { encodeOwnVector } = shaderRun<{ encodeOwnVector: (v: Vec2, own: boolean) => number }>(
    VECTOR_CODEC_WGSL,
    ['encodeOwnVector'],
    {},
  )
  close(
    stood([encodeOwnVector(moving, true), 0, 0, 0], jitter, seen),
    [seen[0] - moving[0] * 0.5 * SIZE[0], seen[1] + moving[1] * 0.5 * SIZE[1]],
    'moving',
  )
})
