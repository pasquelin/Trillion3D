// `transparentShadow`: a blended surface of normal blending casts a shadow as dark as it is opaque, as
// a translucent object shadow — its opacity filtered into the light's mask, the same at every image —
// under any shadow maps. The surface itself casts nothing into the maps: no record flag, no cutout
// row, no cluster bit, and the casters kernel passes every blended cluster by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { asksTransparentShadow } from './transparentShadow.ts'
import { layers, lit } from '../table/materialTable.fixture.ts'
import { surfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { FLAG_MASK } from '../../visibility/types.ts'
import { packClusterFlags } from '../../geometry/dag/layout.ts'
import { CLUSTER_NEVER, CLUSTER_TRANSPARENT } from '../../geometry/dag/clusterFlags.ts'
import { vsmRenderCandidatesWgsl } from '../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'
import { translucentCastersOf } from '../../lighting/shadows/perObject/objectShadowFeed.ts'

const blended = { transparent: true, opacity: 0.5, transparentShadow: true, blending: 'normal' }

test('only a normal-blended surface that asks, transmits nothing and is neither water, sky nor catcher casts', () => {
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
  // A graph's or a displaced surface casts as the blended pass draws it (the object shadow's depth pass draws it so).
  assert.equal(asksTransparentShadow({ ...s, graph: {} } as typeof s), true)
  assert.equal(asksTransparentShadow({ ...s, displacement: {} } as typeof s), true)
  assert.equal(
    asksTransparentShadow({ ...s, opacity: 0 } as typeof s),
    true,
    'at 0 its shadow is nothing',
  )
})

test('the row of such a surface is no cutout row: the maps never cut it', () => {
  const row = (declared: object) =>
    surfaceRow({ ...lit(), transmission: 0, ...declared } as never, layers()).bits & FLAG_MASK
  assert.equal(row(blended), 0)
  assert.equal(row({ ...blended, transparentShadow: false }), 0)
})

test('a blended cluster carries its bit alone, and the casters kernel passes it by', () => {
  const flags = packClusterFlags(false, 3, true)
  assert.equal(flags & CLUSTER_TRANSPARENT, CLUSTER_TRANSPARENT)
  assert.equal(flags >>> 8, 3, 'the level is untouched')
  assert.equal(packClusterFlags(true, 0, true) & CLUSTER_NEVER, CLUSTER_NEVER)
  assert.match(
    vsmRenderCandidatesWgsl(),
    /if\(\(cluster\.flags&\(CLUSTER_NEVER\|CLUSTER_TRANSPARENT\)\)!=0u\)\{return;\}/,
  )
})

test('a node drawing a blended surface that asks casts a translucent object shadow under any maps', () => {
  const node = new Object3D()
  node.castShadow = true
  const asking = { drawSource: { node }, surface: { ...blended, transmission: 0 } }
  const roots = [{ localBox: [-1, -1, -1, 1, 1, 1], pages: [{ drawSource: { node } }] }]
  const blendState = { blendGpu: [asking] as unknown[] }
  const rt = { layout: { selectionRoots: roots }, blendState } as never
  // The volumetric shadows' switch off — virtual maps, or the project switch off — the asked one still casts.
  const casters = translucentCastersOf(rt, false)
  assert.equal(casters.length, 1)
  assert.equal(casters[0]!.asked, true)
  // A surface that no longer asks makes no caster, the list read again with the blend items.
  blendState.blendGpu = [{ ...asking, surface: { ...asking.surface, transparentShadow: false } }]
  assert.equal(translucentCastersOf(rt, false).length, 0)
})
