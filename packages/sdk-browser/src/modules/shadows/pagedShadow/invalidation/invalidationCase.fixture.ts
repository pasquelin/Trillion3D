// The seeded lights and boxes the invalidation of an instance's pages is run over
// (`boxCullInvalidation.test.ts`), and the shipped module.
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { handle, lightView } from './boxCullTables.fixture.ts'
import { UNBOUNDED_EXTENT } from '../../../../geometry/dag/placement/rootReach.ts'
import { castInvalidationWgsl } from './castInvalidationWgsl.ts'
import { inputs } from '../../../../lighting/shadows/pagedShadow/bitsDigest.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { LIGHT_KIND } from '../../../../../../sdk-core/src/scene/light/contracts.ts'

export const INVALIDATION = castInvalidationWgsl(
  pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 63,
    occlusion: false,
  }),
)
const LOCAL_KINDS = [LIGHT_KIND.point, LIGHT_KIND.spot, LIGHT_KIND.rect]
const { LIGHT_KIND_DIRECTIONAL, PAGED_SHADOW_BOX_MOVING } = wgslConstants(INVALIDATION)

/** Case `k`'s light and box, drawn from its seed: the map's projection data and the instance, as the
 *  golden and the receiver-cover test hand them to `pagedShadowStaleBoxPages`. */
export function invalidationCase(k: number) {
  // Two cases in three about the light, their values in a few metres; the third drawn whole.
  const d = inputs(3 * 10 ** 5 + k, { edge: k % 3 ? 64 : 8 }),
    light = lightView(d, k),
    about = k % 3 !== 0
  const near = (n: number) => d.vec(n, () => (about ? Math.fround((d.random() - 0.5) * 16) : d.f()))
  const low = () => d.vec(3, () => Math.fround(d.random() * 1e-3))
  const pd = {
    // A local light's kind: a point, a spot or a rectangle (`LIGHT_KIND`), never a sun's.
    lightKind: light.directional ? LIGHT_KIND_DIRECTIONAL : LOCAL_KINDS[d.int(1, 3) - 1],
    originShiftHigh: near(3),
    originShiftLow: low(),
    handle: handle(d),
    lightRange: about ? d.int(1, 40) : d.f(),
    shiftedToMapUv: light.uv,
    lightViewToClip: light.viewToClip,
    uncached: d.bool(),
    levelsLeft: d.int(-1, 3),
    finestMip: d.int(0, 7),
    coarseDynamicCached: d.bool(),
    levelShapeCutoffSq: d.f(),
    viewSlot: 0,
    wpoThreshold: 0,
    useCover: false,
  }
  // A change's box: its centre, its half extent along the world's axes — finite, as a record's
  // is: past f32 math the list holds the unbounded box (`UNBOUNDED_EXTENT`).
  const centre = near(3),
    dynamic = d.bool(),
    extent = near(3).map((x) => (Number.isFinite(x) ? Math.abs(x) : UNBOUNDED_EXTENT))
  // Along the world's axes: the half axes are the extent on the diagonal.
  const inst = {
    centre,
    flags: dynamic ? PAGED_SHADOW_BOX_MOVING : 0,
    axisX: [extent[0], 0, 0],
    axisY: [0, extent[1], 0],
    axisZ: [0, 0, extent[2]],
    views: 0xffffffff,
    offsetBits: 0,
    offsetDisableSq: 0,
  }
  // A distant light's map (its record's flag, a local light's alone) is one page, its last mip; another light's finest mip may be the last too.
  // Drawn from a stream of its own, so that every other value of the case keeps the draw it had.
  const distant = pd.lightKind !== LIGHT_KIND_DIRECTIONAL && inputs(7 * 10 ** 5 + k).int(0, 7) === 0
  return { pd: { ...pd, finestMip: distant ? 7 : pd.finestMip, distant }, inst }
}
