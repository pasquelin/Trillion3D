// The cull and the candidates of the shadow raster skip what no map takes: the far-shadow test left
// to the CPU subject gathering, the candidate's layout, the main view's filter, the tessellated
// records and each map's own level of detail. Split from `rasterSkips.test.ts` by subject, as the
// bound on a test file's lines asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf, wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { PAGED_SHADOW_RENDER_CANDIDATE_BYTES } from '../../../lighting/shadows/pagedShadow/constants.ts'
import { wgslStructLayout } from '../../../lighting/shadows/pagedShadow/wgslStructLayout.fixture.ts'
import { pagedShadowRenderCandidatesWgsl } from './render/renderCandidatesWgsl.ts'
import { pagedShadowRenderCullWgsl } from './render/renderCullWgsl.ts'
import { PAGED_SHADOW_RENDER_RECORD_WGSL } from './render/renderParamsWgsl.ts'
import { PAGED_SHADOW_RENDER_PARAMS } from '../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { FLAG_MASK } from '../../../visibility/types.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { SUNS_LAYOUT } from '../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { CODE } from './rasterSkips.fixture.ts'

const CULL = pagedShadowRenderCullWgsl(SUNS_LAYOUT)

// The far-shadow test is the reference's CPU subject gathering's alone, which reaches the subjects that are
// no cluster geometry: every caster here is a cluster (`casters/casterFeed.ts`), so a sun's maps take it at
// any distance, and the candidates and the cull carry no such test.
test('a sun takes every cluster caster whatever its distance, whether it casts far shadows or not', () => {
  const candidates = pagedShadowRenderCandidatesWgsl()
  const test = /pagedShadowFarShadowSkipped|pagedShadowRenderFarFlags|pagedShadowRenderFarDepth|farDepth|farDrop|farMeshes/
  assert.doesNotMatch(CULL, test, 'the cull leaves none out by its distance')
  assert.doesNotMatch(candidates, test, 'the candidates leave none out by its distance')
  // The cull's walk of a candidate's light still drops what no map takes: the light groups, the
  // first-person split and a local light's range.
  const cull = functionsOf(CULL, ['pagedShadowRenderCullCandidate'])
  assert.ok(cull.includes('pagedShadowCandSharesChannel('))
  assert.ok(cull.includes('if(!directional&&pagedShadowCasterPastRange('))
})

// The candidate carries its sphere and the three half axes of its box (the frustum cull's volume), its
// group's and its parent's bounds and errors, each map judging its own level of detail
// (`pagedShadowRenderLodAt`): the first two vec3s followed by a scalar, the third by a pad,
// and last the fit of the half axes and the previous pose's (twelve floats, three vec4s from byte 160:
// the pads of the vec3s they would take, `pagedShadowCandFit`, `pagedShadowCandPrevAxes`).
test('the candidate kernel reads its placement’s words once, and lays the candidate out for the cull', () => {
  {
    const code = pagedShadowRenderCandidatesWgsl()
    assert.equal(
      functionsOf(code, ['pagedShadowRenderCaster']).match(/pagedShadowRootWords\(w\)/g)?.length,
      1,
      'its placement’s words, read once',
    )
    assert.ok(
      (code.match(/var<storage/g)?.length ?? 0) <= 8,
      'within the eight storage buffers a stage holds',
    )
  }
  const candidate = wgslStructLayout(CULL, 'PagedShadowRenderCandidate')
  assert.equal(candidate.size, PAGED_SHADOW_RENDER_CANDIDATE_BYTES)
  const { a0, a1, a2, corners, flags, tail0, tail1, tail2 } = candidate.offsets
  assert.deepEqual([a0, a1, a2], [32, 48, 64], 'the half axes, each with a scalar behind it')
  assert.deepEqual([corners, flags], [44, 60], 'the scalars fill the vec3s’ fourth words')
  assert.deepEqual(
    [tail0, tail1, tail2],
    [160, 176, 192],
    'the fit and the previous axes behind the rest',
  )
})

test('a caster the main view’s filter leaves out casts no shadow, none where no filter is named', () => {
  const candidates = pagedShadowRenderCandidatesWgsl()
  // Placements 1, 3 and 95 are left out; the bits start at word 7 of the cut's `work`.
  const bits = Array.from({ length: 12 }, () => 0)
  bits[7] = 0b1010
  bits[9] = 2 ** 31
  const run = (filterBase: number) =>
    shaderRun<{ pagedShadowRenderFilteredOut: (w: number) => boolean }>(
      candidates,
      ['pagedShadowRenderFilteredOut'],
      {
        ...wgslConstants(candidates),
        params: { filterBase },
        filterBits: bits,
        arrayLength: () => bits.length,
      },
    )
  const filtered = run(7)
  assert.deepEqual([0, 1, 2, 3, 4].map(filtered.pagedShadowRenderFilteredOut), [
    false,
    true,
    false,
    true,
    false,
  ])
  assert.equal(filtered.pagedShadowRenderFilteredOut(95), true, 'a bit of the third word')
  assert.equal(filtered.pagedShadowRenderFilteredOut(94), false)
  assert.equal(filtered.pagedShadowRenderFilteredOut(5000), false, 'a placement past the bits')
  assert.equal(run(0).pagedShadowRenderFilteredOut(1), false, 'no filter named: every placement casts')
  // The skip, in the candidates, after the cut's world gate: but for an object that stands for a
  // first-person one or casts while hidden, which the filter hides from the view and which casts all the same.
  assert.ok(
    pagedShadowRenderCandidatesWgsl().includes(
      'if(!worldDraws(i,w)||(pagedShadowRenderFilteredOut(w)&&(roots.word&384u)==0u)){return;}',
    ),
  )
  assert.equal(PAGED_SHADOW_RENDER_PARAMS.at.filterBase !== undefined, true, 'the parameters carry it')
})

// A displaced surface's record is marked for the tessellation where its light's maps ask it
// (`PagedShadowRenderParams.tessellated`): candidate, then the record the cull emits (bit 23); the raster
// drops it. (The commands and their expand are gone: the cull emits the records itself.)
test('a displaced surface’s records are marked from its candidate to the raster, which draws none of their triangles', () => {
  const { pagedShadowRecordTessellated } = shaderRun<{ pagedShadowRecordTessellated(r: number[]): boolean }>(
    PAGED_SHADOW_RENDER_RECORD_WGSL,
    ['pagedShadowRecordTessellated'],
    {},
  )
  assert.deepEqual(
    [1 << 23, 0, 1 << 22].map((y) => pagedShadowRecordTessellated([0, y, 0, 0])),
    [true, false, false],
  )
  // An opaque row is marked, a masked one too: the patches cut it out (`pagedShadowTessDiceWgsl`).
  const mark = 'params.tessellated!=0u&&tessellatedFlags(page)'
  const candidates = pagedShadowRenderCandidatesWgsl()
  assert.ok(candidates.includes(`${mark};`) && !candidates.includes(`${FLAG_MASK}u)==0u`))
  const cull = functionsOf(CULL, ['pagedShadowRenderCullViews'])
  for (const text of [
    'select(PAGED_SHADOW_RENDER_TESSELLATE_LOCAL,PAGED_SHADOW_RENDER_TESSELLATE_DIRECTIONAL,directional)',
    // The kind of light's bit: `tessKind`, `kind` being the cull's own now (the occlusion's culls).
    '(cand.flags&PAGED_SHADOW_RENDER_CAND_TESSELLATED)!=0u&&(params.tessellated&tessKind)!=0u',
    '|select(0u,1u<<23u,tessellated)',
  ])
    assert.ok(cull.includes(text), text)
  const vs = functionsOf(CODE, ['pagedShadowRenderVs'])
  const drop = vs.indexOf(
    'if(pagedShadowRecordTessellated(record)){out.position=pagedShadowRenderNan();return out;}',
  )
  assert.ok(drop > 0 && drop < vs.indexOf('pages['), 'dropped before its row is read')
})

// Each map's view selects its own level of detail (`pagedShadowRenderLodAt`), as the reference's shadow
// views each select their clusters: the cut rule on the
// cluster's error and its parent's in the view's own pixels. A sun level 200 m tall over 16 384
// texels: 81.92 texels a metre at mip 0, a threshold of one texel.
test('a map’s view draws the clusters its own texels ask: the cut rule in its pixels', () => {
  const run = shaderRun<{
    pagedShadowRenderEdgeScale(...a: unknown[]): number
    pagedShadowRenderErrorShows(...a: unknown[]): boolean
    pagedShadowRenderLodAt(...a: unknown[]): number
  }>(CULL, ['pagedShadowRenderEdgeScale', 'pagedShadowRenderErrorShows', 'pagedShadowRenderLodAt'], {
    ...wgslConstants(CULL),
    params: { threshold: 1 },
  })
  const identity = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const ortho = new Mat([0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 1])
  const focal = 0.5 * 0.01 * 16384
  const lens = { focal, near: 0, perspective: false }
  assert.equal(run.pagedShadowRenderEdgeScale([0, 0, 0], 1, identity, ortho, lens), 1, 'ortho: one')
  // A perspective view: the ball's smallest projected edge scale (the reference's
  // `GetProjectedEdgeScales`, `.x`). A ball of radius 10 on the axis 12 away: the depth of its
  // nearest point, 2, times the cosine of the angle its tangent makes, sqrt(44) / 12.
  const perspective = new Mat([1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0])
  const seen = { focal, near: 0.1, perspective: true }
  const edge = (2 * Math.sqrt(44)) / 12
  const near = run.pagedShadowRenderEdgeScale([0, 0, -12], 10, perspective, perspective, seen)
  assert.ok(Math.abs(near - edge) <= 1e-4 * edge, `${near}`)
  // A point 30 away: its depth.
  const point = run.pagedShadowRenderEdgeScale([0, 0, -30], 0, perspective, perspective, seen)
  assert.ok(Math.abs(point - 30) <= 1e-4 * 30, `${point}`)
  // A ball wholly behind the near plane has no scale.
  assert.equal(run.pagedShadowRenderEdgeScale([0, 0, 12], 1, perspective, perspective, seen), 0)
  // An error shows where scale · t <= focal · error, multiplied out: none for an error of zero, none
  // lost to a division by a scale of zero.
  assert.equal(run.pagedShadowRenderErrorShows(point, 0.5, focal), 30 <= focal * 0.5)
  assert.equal(run.pagedShadowRenderErrorShows(0, 0.5, focal), true, 'a ball behind the near plane')
  assert.equal(run.pagedShadowRenderErrorShows(0, 0, focal), false, 'a zero error never shows')
  assert.equal(run.pagedShadowRenderErrorShows(1, 2 / focal, focal), true, 'within the threshold it shows')
  const CHILD = wgslConstants(CULL).PAGED_SHADOW_RENDER_CAND_CHILD_RESIDENT
  const cand = (own: number, parent: number, child = true) => ({
    ...{ c: [0, 0, 0, 1], l: [0, 0, 0], row: 0, corners: 3, flags: child ? CHILD : 0 },
    ...{ own: [0, 0, 0, 0.5], parent: [0, 0, 0, 1] },
    errors: [own, parent],
  })
  const draws = (own: number, parent: number, child?: boolean) =>
    run.pagedShadowRenderLodAt(cand(own, parent, child), 1, 1, focal) !== 0
  assert.equal(draws(0.01, 0.02), true, 'its error within a texel, its parent past it')
  assert.equal(draws(0.02, 0.04), false, 'too coarse, its finer group resident')
  assert.equal(draws(0.02, 0.04, false), true, 'too coarse, its finer group not resident')
  assert.equal(draws(0.005, 0.01), false, 'its parent fine enough')
  assert.equal(draws(0.005, -1), true, 'a root')
  assert.equal(
    run.pagedShadowRenderLodAt(cand(0.02, 0.04, false), 1, 1, focal),
    wgslConstants(CULL).PAGED_SHADOW_RENDER_LOD_BEHIND,
    'drawn behind: over a texel, its finer group not resident',
  )
})
