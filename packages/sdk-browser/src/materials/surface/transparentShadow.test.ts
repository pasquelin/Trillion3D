// `transparentShadow`: a blended surface of normal blending casts a shadow as dark as it is opaque,
// by a cutout kept where its alpha is above a noise of the map's pixel. The option is read in four places —
// the material record's flag, the row's cutout bit, the cluster's bit, the shadow kernels' text —
// and each reads the one rule (`asksTransparentShadow`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { asksTransparentShadow, castsFromRecord, shadowOpacityOf } from './transparentShadow.ts'
import { createMaterialTable } from '../table/materialTable.ts'
import { layers, lit, sentWords, F } from '../table/materialTable.fixture.ts'
import { MATERIAL_RECORD_WORDS, MATERIAL_SHADOW_CUTOUT } from '../table/materialLayout.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { surfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { FLAG_MASK } from '../../visibility/types.ts'
import { packClusterFlags } from '../../geometry/dag/layout.ts'
import {
  CLUSTER_NEVER,
  CLUSTER_SHADOW_CUTOUT,
  CLUSTER_TRANSPARENT,
} from '../../geometry/dag/clusterFlags.ts'
import { maskKeepWgsl } from '../../visibility/shader/pageWgsl.ts'
import { maskAlphaWgsl } from '../virtual/wgsl.ts'
import { maskSetOf } from '../graph/maskProgram.ts'
import { vsmRenderCandidatesWgsl } from '../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'

const blended = { transparent: true, opacity: 0.5, transparentShadow: true, blending: 'normal' }

/** Whether the record of `declared` holds `MATERIAL_FLAG.shadowCutout`. */
function flagged(declared: object) {
  const { device, textureWrites } = fakeDevice()
  const table = createMaterialTable()
  const { rank } = table.surface({ ...lit(), ...declared }, layers())
  table.viewFor(device)
  return (
    (sentWords(textureWrites)[rank * MATERIAL_RECORD_WORDS + F.flags] & MATERIAL_SHADOW_CUTOUT) !==
    0
  )
}

test('only a normal-blended surface that asks, transmits nothing and is neither water, sky, catcher nor graph casts', () => {
  const s = { ...blended, transmission: 0 } as Parameters<typeof asksTransparentShadow>[0]
  assert.equal(asksTransparentShadow(s), true)
  assert.equal(asksTransparentShadow(undefined), false, 'a record without a surface')
  assert.equal(asksTransparentShadow({ ...s, transparentShadow: false }), false)
  assert.equal(asksTransparentShadow({ ...s, transparent: false }), false)
  assert.equal(asksTransparentShadow({ ...s, blending: 'additive' }), false)
  assert.equal(asksTransparentShadow({ ...s, transmission: 0.2 }), false)
  assert.equal(asksTransparentShadow({ ...s, water: true }), false)
  assert.equal(asksTransparentShadow({ ...s, sky: true }), false)
  assert.equal(asksTransparentShadow({ ...s, family: 'shadow' }), false)
  assert.equal(asksTransparentShadow({ ...s, graph: {} }), false, 'its record holds no opacity')
  assert.equal(asksTransparentShadow({ ...s, displacement: {} }), false, 'dicing knows no pixel')
  assert.equal(asksTransparentShadow({ ...s, opacity: 0 }), true, 'at 0 its alpha keeps nothing')
})

test('the material record holds the flag for an opted-in normal blended surface alone', () => {
  assert.equal(flagged({ ...blended, transmission: 0 }), true)
  assert.equal(flagged({ transparent: true, opacity: 0.5, transmission: 0 }), false, 'unasked')
  assert.equal(flagged({ ...blended, blending: 'additive', transmission: 0 }), false)
  assert.equal(flagged({ ...blended, transmission: 0.5 }), false, 'transmissive')
  assert.equal(flagged({ ...blended, water: true, transmission: 0 }), false, 'water')
  assert.equal(
    flagged({ ...blended, opacity: 0, transmission: 0 }),
    true,
    'its alpha keeps nothing',
  )
})

test('the row of such a surface is a cutout row; an unasked blended surface is not', () => {
  const row = (declared: object) =>
    surfaceRow({ ...lit(), transmission: 0, ...declared } as never, layers()).bits & FLAG_MASK
  assert.equal(row(blended) !== 0, true)
  assert.equal(row({ ...blended, transparentShadow: false }), 0)
})

test('the cluster bit is packed for a blended cluster that asks, and for no other', () => {
  const flags = packClusterFlags(false, 3, true, true)
  assert.equal((flags & CLUSTER_SHADOW_CUTOUT) !== 0, true)
  assert.equal((flags & CLUSTER_TRANSPARENT) !== 0, true)
  assert.equal(flags >>> 8, 3, 'the level is untouched')
  assert.equal(packClusterFlags(false, 3, true, false) & CLUSTER_SHADOW_CUTOUT, 0)
  assert.equal(packClusterFlags(true, 0, true, true) & CLUSTER_NEVER, CLUSTER_NEVER)
})

test('the casters kernel accepts a blended cluster only with the bit', () => {
  const text = vsmRenderCandidatesWgsl()
  assert.match(text, /CLUSTER_SHADOW_CUTOUT/)
  assert.match(
    text,
    /\(cluster\.flags&CLUSTER_NEVER\)!=0u\|\|\(cluster\.flags&\(CLUSTER_TRANSPARENT\|CLUSTER_SHADOW_CUTOUT\)\)==CLUSTER_TRANSPARENT/,
  )
})

test('only the shadow passes that know the pixel cut by the noise', () => {
  const sample = maskAlphaWgsl(false)
  const hashed = new RegExp(`m\\.flags&${MATERIAL_SHADOW_CUTOUT}u`)
  assert.doesNotMatch(maskKeepWgsl(sample).text, hashed)
  const shadow = maskKeepWgsl(sample, {
    ...maskSetOf([], 0, sample),
    noise: 1,
    stochastic: true,
  }).text
  assert.match(shadow, hashed)
  assert.match(shadow, /if\(m\.cut<=0\.0&&!hashed\)\{return true;\}/)
  assert.match(shadow, /if\(hashed\)\{return alpha>interleavedGradientNoise\(pixel,0\.0\);\}/)
})

test('the opacity a shadow reads is that of a surface that asks, 0 otherwise', () => {
  assert.equal(shadowOpacityOf(blended as never), 0.5)
  assert.equal(shadowOpacityOf({ ...blended, transparentShadow: false } as never), 0)
})

test('a record casts when it is opaque, or blended and asks', () => {
  assert.equal(castsFromRecord({ transparent: false }), true)
  assert.equal(castsFromRecord({ transparent: true }), false)
  assert.equal(castsFromRecord({ transparent: true, material: blended as never }), true)
})
