// The shadow passes share one text of each helper (`PAGED_SHADOW_PROJECTION_DATA_WGSL`): the clipmap level
// and distance, the cube face, a view's depth from device depth, a local map's pixel footprint and a
// sun's back face. The marking, the projection and the blended surfaces' read call them with their
// own view's words; no pass holds a copy of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowVariants } from '../../../gpu/core/engineShaders.pagedShadow.fixture.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from './projection/projectionDataWgsl.ts'
import { directShadowWgsl } from '../../direct/shadowWgsl.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'

const SHARED = [
  'pagedShadowLevelOfDistanceSq',
  'pagedShadowStartLevel',
  'pagedShadowDistanceSqToOrigin',
  'pagedShadowCubeFace',
  'pagedShadowViewDepthOfDeviceZ',
  'pagedShadowLocalPixelFootprint',
  'pagedShadowFacesAwayFromSun',
]
/** A pass's own copy of a shared helper would be a function of the same role under another name. */
const COPY =
  /fn (\w*(?:CubeFace|LevelOfDistance|StartLevel|DistanceSqToOrigin|ViewDepthOf|PixelFootprint|FacesAway)\w*)\(/g

test('one text of each shared helper, in every pass that declares it', () => {
  for (const name of SHARED)
    assert.equal(wgslSource(PAGED_SHADOW_PROJECTION_DATA_WGSL).split(`fn ${name}(`).length, 2, name)
  const texts: Record<string, string> = {
    ...pagedShadowVariants(),
    BLENDED_READ: wgslModule(directShadowWgsl()),
  }
  for (const [module, code] of Object.entries(texts)) {
    for (const name of SHARED)
      assert.ok(code.split(`fn ${name}(`).length <= 2, `${module} declares ${name} once at most`)
    for (const [, name] of code.matchAll(COPY))
      assert.ok(
        SHARED.includes(name) || name === 'pagedShadowFacesAwayFromLocal',
        `${module}: no copy ${name}`,
      )
  }
  // The marking reads its own view's words, the projection its own.
  const marking = texts.PAGED_SHADOW_MARKING_PIXELS,
    projection = texts.PAGED_SHADOW_PROJECTION_SUNS
  assert.ok(
    marking.includes('pagedShadowViewDepthOfDeviceZ(deviceZ,pagedShadowMarking.depthFromDeviceZ)'),
  )
  assert.ok(
    projection.includes('pagedShadowViewDepthOfDeviceZ(deviceZ,pagedShadowView.depthFromDeviceZ)'),
  )
  assert.ok(marking.includes(',pagedShadowMarking.viewToClip,vec2f(pagedShadowMarking.viewSize),'))
  assert.ok(projection.includes(',pagedShadowView.viewToClip,pagedShadowView.viewPixels.xy)'))
})
