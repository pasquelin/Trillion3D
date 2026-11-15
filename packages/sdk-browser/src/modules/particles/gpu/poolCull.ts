// An effect's scalability, as Niagara's world manager culls a system (`NiagaraWorldManager.cpp`,
// `DistanceCull`, `ViewBasedCulling`): past its `distance` from the eye at once, or its sphere out
// of the view for `outsideView` seconds of the world; then it reacts as its `reaction` says —
// `'pause'` (Niagara's PauseResume: held as it stands, drawn), `'asleep'` (DeactivateResume: it
// spawns nothing, its particles live out), `'asleepAndClear'` (DeactivateImmediateResume: cleared)
// — and wakes when it passes again: spawning again, a cleared one started again, its warm-up
// stepped. It is tested at every image the world draws, against the main view.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import {
  frustumExcludesSphere,
  frustumPlanesFromMatrix,
  FRUSTUM_PLANE_VALUES,
} from '../../../../../math/src/geometry/frustum/frustum.ts'
import type { PoolRing } from './poolStep.ts'
import { shareInto } from './qualityShare.ts'

/** What the culling reads of the image: the view's planes in the world, the eye, and the world's
 *  clock in seconds (a pause holds it). */
export type CullView = {
  readonly planes: Float64Array
  readonly eye: Float64Array
  time: number
}

/** A view of no image yet. */
export const cullView = (): CullView => ({
  planes: new Float64Array(FRUSTUM_PLANE_VALUES),
  eye: new Float64Array(3),
  time: 0,
})

/** Writes the image's view `seen` into `view`: its planes from the world's `viewProj`, its `eye`,
 *  the world's clock `time` — read here, never handed (docs/engine/rules-across-files.md, "No
 *  garbage in a frame"). */
export function seeView(
  view: CullView,
  seen: { readonly viewProj: ArrayLike<number>; readonly eye: ArrayLike<number>; time: number },
) {
  frustumPlanesFromMatrix(view.planes, seen.viewProj)
  view.eye.set(seen.eye)
  view.time = seen.time
}

/** Whether `pool`'s `cull` culls it from `view`, the world's time it was last seen kept in `ring`
 *  (never, at its first image: an effect made out of the view is culled at once, as Niagara's). */
function culls(pool: ParticlePool, ring: PoolRing, view: CullView) {
  const cull = pool.spawn.cull,
    o = pool.origin,
    e = view.eye
  if (!cull) return false
  const dx = o[0] - e[0],
    dy = o[1] - e[1],
    dz = o[2] - e[2],
    far = cull.distance ?? Infinity
  if (dx * dx + dy * dy + dz * dz > far * far) return true
  if (cull.radius === undefined) return false
  if (!frustumExcludesSphere(view.planes, o[0], o[1], o[2], cull.radius)) ring.seen = view.time
  return view.time - ring.seen > (cull.outsideView ?? 1)
}

/** The ring a pool that holds no state on the device is culled with (`cullUnheld`). */
const unheld: PoolRing = {
  cursor: 0,
  born: 0,
  clock: 0,
  owed: 0,
  share: 1,
  restarts: 0,
  seen: -Infinity,
}

/** Culls or wakes `pool`, which holds no state on the device, from `view` as at its first image,
 *  never seen before (`cullPool`): an effect the view culls from its birth is never made. */
export function cullUnheld(pool: ParticlePool, view: CullView) {
  unheld.seen = -Infinity
  cullPool(pool, unheld, view)
}

/**
 * Culls or wakes `pool` from `view` (`culls`): culled, its rate spawns nothing, else its share at
 * the world's effects quality (`PoolRing.share`, `shareInto`).
 * Culled to `'asleepAndClear'`, the default, it is emptied, nothing asked ahead; woken from it,
 * started again, its warm-up asked.
 */
export function cullPool(pool: ParticlePool, ring: PoolRing, view: CullView) {
  const culled = culls(pool, ring, view)
  if (culled !== pool.culled) {
    pool.culled = culled
    if ((pool.spawn.cull?.reaction ?? 'asleepAndClear') === 'asleepAndClear') {
      pool.restart()
      if (culled) pool.ahead = 0
    }
  }
  shareInto(ring, pool)
}
