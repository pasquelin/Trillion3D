// `transparentShadow`: a blended surface of normal blending casts a shadow as dark as it is opaque, as
// a translucent object shadow — its opacity filtered into the light's mask, the same at every image —
// under any shadow maps. The surface itself casts nothing into the maps: no record flag, no cutout
// row, and the casters kernel passes every blended cluster by (`CLUSTER_MAPLESS`). A frosted
// transmissive surface is the exception: it casts into the maps as an opaque one does (`castsFrosted`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import {
  asksTransparentShadow,
  castsFrosted,
  castsIntoMaps,
  drawsIntoImprints,
  FROSTED_ROUGHNESS,
  showsInImprints,
} from './transparentShadow.ts'
import { layers, lit } from '../table/materialTable.fixture.ts'
import { surfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { FLAG_MASK } from '../../visibility/types.ts'
import { packClusterFlags } from '../../geometry/dag/layout.ts'
import {
  CLUSTER_MAPLESS,
  CLUSTER_CARDLESS,
  CLUSTER_NEVER,
  CLUSTER_TRANSPARENT,
} from '../../geometry/dag/clusterFlags.ts'
import { pagedShadowRenderCandidatesWgsl } from '../../modules/shadows/kit.fixture.ts'
import { translucentCastersOf } from '../../lighting/shadows/perObject/translucentCasters.ts'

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

test('a blended cluster carries its bit alone, and the casters kernel passes it by, but a frosted one', () => {
  const flags = packClusterFlags(false, 3, { transparent: true })
  assert.equal(flags & CLUSTER_TRANSPARENT, CLUSTER_TRANSPARENT)
  assert.equal(flags & CLUSTER_MAPLESS, CLUSTER_MAPLESS, 'left out of the maps')
  assert.equal(flags >>> 8, 3, 'the level is untouched')
  assert.equal(packClusterFlags(true, 0, { transparent: true }) & CLUSTER_NEVER, CLUSTER_NEVER)
  assert.match(
    pagedShadowRenderCandidatesWgsl(),
    /if\(\(cluster\.flags&\(CLUSTER_NEVER\|CLUSTER_MAPLESS\)\)!=0u\)\{return;\}/,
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

test('a frosted transmissive surface casts into the shadow maps, a clear one lets the light through', () => {
  const glass = { transparent: true, transmission: 0.5 }
  assert.equal(castsFrosted({ ...glass, roughness: 0.6 }), true, 'a frosted globe')
  assert.equal(castsFrosted({ ...glass, roughness: FROSTED_ROUGHNESS }), true, 'at the threshold')
  assert.equal(castsFrosted({ ...glass, roughness: 0.05 }), false, 'a window')
  assert.equal(
    castsFrosted({ ...glass, roughness: 1, roughnessMap: {} as never }),
    false,
    'a glTF window, its roughness in its map',
  )
  assert.equal(
    castsFrosted({ transparent: true, roughness: 0.6 }),
    false,
    'blended, transmitting nothing',
  )
  for (const kind of [{ water: true }, { sky: true }, { family: 'shadow' }])
    assert.equal(castsFrosted({ ...glass, roughness: 0.6, ...kind }), false, JSON.stringify(kind))
  // A frosted blended cluster stays in the maps, as an opaque one does.
  assert.equal(
    packClusterFlags(false, 0, { transparent: true, mapless: false }) & CLUSTER_MAPLESS,
    0,
  )
  assert.equal(packClusterFlags(false, 0) & CLUSTER_MAPLESS, 0)
  assert.equal(castsIntoMaps({ transparent: true, frosted: true }), true)
  assert.equal(castsIntoMaps({ transparent: true }), false, 'clear glass')
  assert.equal(castsIntoMaps({}), true, 'opaque')
})

test('what transmits shows in the imprints, as the distance fields hold it, and no other blended surface does', () => {
  const pane = { transmission: 0.4, roughness: 0.06 }
  assert.equal(showsInImprints(pane), true)
  assert.equal(
    showsInImprints({ ...pane, transmission: 0.95 }),
    true,
    'clear glass stops a ray too',
  )
  assert.equal(showsInImprints({ transmission: 0 }), false, 'an opaque surface is not blended')
  assert.equal(showsInImprints(undefined), false)
  assert.equal(
    showsInImprints({ ...pane, transparent: true }),
    false,
    'blended by its alpha: out of the fields',
  )
  for (const kind of [{ water: true }, { sky: true }, { family: 'shadow' }])
    assert.equal(showsInImprints({ ...pane, ...kind }), false, JSON.stringify(kind))
  assert.equal(drawsIntoImprints({}), true, 'opaque')
  assert.equal(drawsIntoImprints({ transparent: true, carded: true }), true)
  assert.equal(drawsIntoImprints({ transparent: true }), false)
  // A blended cluster leaves the imprints by default, one that shows there keeps its other bits; an opaque one is never out.
  assert.equal(
    packClusterFlags(false, 0, { transparent: true }) & CLUSTER_CARDLESS,
    CLUSTER_CARDLESS,
  )
  assert.equal(
    packClusterFlags(false, 0, { transparent: true, cardless: false }) & CLUSTER_CARDLESS,
    0,
  )
  assert.equal(
    packClusterFlags(false, 0, { transparent: true, cardless: false }) & CLUSTER_MAPLESS,
    CLUSTER_MAPLESS,
  )
  assert.equal(packClusterFlags(false, 0) & CLUSTER_CARDLESS, 0)
})
