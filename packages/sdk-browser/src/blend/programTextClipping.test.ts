// The transparent programs' clipping code: absent from a view without a plane, in the fragment entries on a device
// without clip distances, in the vertex stage on one that has them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendShader } from './shader.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { blendFrontShader } from './frontStageWgsl.ts'

/** The pixel test that opens a fragment entry: of the vertex struct, or of the stage's input the layers' motion
 *  pass builds of its own interpolants (`VSMoved`, `vsOutOfMoved`, `cutBlendByPixel`). */
const GUARD = String.raw`if\(blendClipped\((?:in|vsOutOfMoved\(in\))\)\)\{discard;\}`

/** The fragment entries that take the vertex struct or the layers' motion pass's, each with whether the pixel
 *  test opens it. */
const fragmentEntries = (code: string) =>
  [
    ...code.matchAll(
      new RegExp(String.raw`@fragment fn (\w+)\(in:VS(?:Out|Moved)\b[^{]*\{(\s*${GUARD})?`, 'g'),
    ),
  ].map(([, name, guard]) => [name, !!guard] as const)

/** What a module made to cut at the plane adds beyond the plain module, one way or the other. */
const PLANE_CODE = [
  'clip_distances',
  'VSOutClipped',
  'VSOutWithClip',
  'blendClipped',
  'uni.clipPlane',
]

test('the module of a view without a plane holds none of the clipping code, whatever stages it takes', () => {
  const stage = transmitWgsl({}, false)
  for (const code of [
    blendShader({}),
    blendShader({}, { stage }),
    blendFrontShader(1),
    blendFrontShader(2),
    wgslModule(blendVertexWgsl(true)),
    wgslModule(blendVertexWgsl(false)),
  ])
    for (const text of PLANE_CODE)
      assert.ok(!code.includes(text), `${text} is not in the module without a plane`)
})

test('a device without clip distances tests the pixel against the plane in each fragment entry, and only there', () => {
  const stage = transmitWgsl({}, false)
  const guard = new RegExp(String.raw`\n ${GUARD}`, 'g'),
    clipFn = /\nfn blendClipped\(in:VSOut\)->bool\{[^}]*\}\n/,
    distanceFn = /fn planeDistance\([^}]*\}\n/
  for (const [plain, code] of [
    [blendShader({}), blendShader({}, { clipping: 'pixel' })],
    [blendShader({}, { stage }), blendShader({}, { stage, clipping: 'pixel' })],
    [blendFrontShader(1), blendFrontShader(1, 'pixel')],
    [blendFrontShader(2), blendFrontShader(2, 'pixel')],
  ]) {
    const entries = fragmentEntries(code)
    assert.ok(entries.length >= 1, 'entries read')
    assert.ok(
      entries.every(([, guarded]) => guarded),
      `${entries.map(([name]) => name)}`,
    )
    assert.ok(
      code.includes(
        'fn blendClipped(in:VSOut)->bool{return planeDistance(uni.clipPlane,in.view)<0.0;}',
      ),
    )
    assert.ok(!code.includes('clip_distances') && !code.includes('VSOutClipped'))
    // Those guards, that function and the plane's distance are all it adds: the plain module is
    // the rest, word for word.
    assert.equal(code.replace(guard, '').replace(clipFn, '').replace(distanceFn, ''), plain)
  }
  assert.ok(
    fragmentEntries(blendShader({}, { stage, clipping: 'pixel' })).length >= 8,
    'the lit, covered and transmissive ones',
  )
})

test('a device that has clip distances cuts at the view’s plane in the vertex stage', () => {
  const stage = transmitWgsl({}, false)
  for (const code of [
    blendShader({}, { clipping: 'distance' }),
    blendShader({}, { stage, clipping: 'distance' }),
    blendFrontShader(1, 'distance'),
  ]) {
    assert.ok(
      code.indexOf('enable clip_distances;') >= 0 &&
        code.indexOf('enable clip_distances;') < code.indexOf('struct '),
    )
    assert.ok(code.includes('@builtin(clip_distances) clipDistances:array<f32,1>'))
    assert.ok(code.includes('fn vs(') && code.includes('->VSOutClipped{'))
    assert.equal(code.split('VSOutWithClip(out,1.0)').length, 2, 'a dropped lane is kept')
    assert.ok(code.includes('VSOutWithClip(out,planeDistance(uni.clipPlane,out.view))'))
    assert.ok(!code.includes('blendClipped'))
    assert.ok(
      fragmentEntries(code).length >= 1 && fragmentEntries(code).every(([, guarded]) => !guarded),
    )
  }
})
