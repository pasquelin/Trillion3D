import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { UNIT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import { clearTouched, touch, untouched, type Touched } from './reach.ts'
import { seeRoots, seeSurfaces, unseenRoots, type SightRoot } from './rootsSight.ts'

/**
 * WHAT CHANGED IN THE SCENE THE CUBE CAPTURES SEE, read from the signals the engine already keeps for
 * its other caches, never a tracker of its own beside them: the roots' journal and the journal of the
 * surfaces written (`surfaceJournals`), read by `rootsSight.ts`, the light store's revisions (`transportEpoch`, a light's own
 * `revision`), and the sky light's epoch the probes restart on (`skyEpoch`). What it keeps is where
 * each thing stood when last seen, so a change touches where it stood and where it stands
 * (`reach.ts`): a root's world box, none while it is parked, hidden or let go; a lamp's place grown by
 * its range; the whole world for a sun, a light of no range, the exposure the captures are drawn at
 * where a light blends it in (`lookAtExposure`), what lights the whole scene changing
 * (`sceneWideEpoch`: the environment, the air, the view) or the sky light. The first look takes
 * the scene as it stands and touches nothing; a still scene compares a few counters a look, and reads
 * the exposure only where a light blends it in.
 */

/** What the sight reads of a runtime. */
export interface SightRuntime {
  readonly layout: { readonly selectionRoots: readonly SightRoot[]; readonly ranksEpoch?: number }
  readonly lights: {
    readonly store: Pick<
      SceneLightStore,
      'transportEpoch' | 'sceneWideEpoch' | 'ids' | 'slotOf' | 'revision' | 'light'
    >
  }
  readonly bounce: { readonly skyEpoch: number }
}

/** What a light touches: a lamp's place grown by its range; a sun, or one of no range, the world. */
interface LightSeen {
  readonly revision: number
  readonly place: readonly number[] | undefined
}

const placeOfLight = (light: SceneLight | undefined): LightSeen['place'] => {
  if (!light || light.kind === 'directional' || !light.position || light.range === undefined)
    return undefined
  const [x, y, z] = light.position
  const r = light.range
  return [x - r, y - r, z - r, x + r, y + r, z + r]
}

/** The lights of `store` that changed since `seen` was written — added, set or removed —, where they
 *  stood and where they stand touched. */
function seeLights(
  seen: Map<string, LightSeen>,
  store: SightRuntime['lights']['store'],
  t: Touched,
) {
  const gone = new Set(seen.keys())
  for (const id of store.ids) {
    gone.delete(id)
    const revision = store.revision[store.slotOf(id)]
    const was = seen.get(id)
    if (was?.revision === revision) continue
    const place = placeOfLight(store.light(id))
    if (was) touch(t, was.place)
    touch(t, place)
    seen.set(id, { revision, place })
  }
  for (const id of gone) {
    touch(t, seen.get(id)!.place)
    seen.delete(id)
  }
}

/** What the lights of `store` touched since `last`: the lights changed, where they stood and stand,
 *  and the whole world where what lights the whole scene changed (`sceneWideEpoch`: its environment,
 *  its air, its view, a fold of the lights), whatever lamp changed beside it. */
function lookAtLights(
  lights: Map<string, LightSeen>,
  last: Last,
  store: SightRuntime['lights']['store'],
  t: Touched,
) {
  if (store.sceneWideEpoch !== last.wide && !Number.isNaN(last.wide)) t.all = true
  last.wide = store.sceneWideEpoch
  if (store.transportEpoch === last.lights) return
  last.lights = store.transportEpoch
  seeLights(lights, store, t)
  last.blending = 0
  for (const id of store.ids) if ((store.light(id)?.inverseExposureBlend ?? 0) > 0) last.blending++
}

/** The share the exposure the captures are drawn at may move by, unseen. The captures run no meter:
 *  the exposure is the one the engine holds — a fixed one, the bias, the manual camera and its
 *  lens —, and the share keeps a held value nudged by rounding, or a slider's last hair, from
 *  drawing every capture again. */
const EXPOSURE_TOLERANCE = 0.02

/** The exposure the captures are drawn at, which `exposure` reads, seen: where a light blends it
 *  into its strength (`inverseExposureBlend`) and it moved past the tolerance since the last it
 *  touched, the whole world is touched; where none does, it lights no capture and is not read — the
 *  light that comes to blend it touches its own place, and the exposure is held from then on. */
function lookAtExposure(last: Last, exposure: () => number, t: Touched) {
  if (last.blending === 0) {
    last.exposure = NaN
    return
  }
  const now = exposure()
  if (Number.isNaN(last.exposure)) last.exposure = now
  else if (Math.abs(now / last.exposure - 1) > EXPOSURE_TOLERANCE) {
    last.exposure = now
    t.all = true
  }
}

/** The exposure of a view that holds none. */
const unitExposure = () => UNIT_EXPOSURE

/** What the sight read last: the store's light, its scene-wide changes, the sky's epoch, the lights
 *  that blend the exposure in and the exposure it touched the world at. */
interface Last {
  lights: number
  wide: number
  sky: number
  blending: number
  exposure: number
}

/** The sight of a runtime's scene: `take` reads what changed since its last look, `dispose` closes
 *  the surfaces' journal it holds. */
export function createSceneSight() {
  const roots = unseenRoots()
  const lights = new Map<string, LightSeen>()
  const last: Last = { lights: NaN, wide: NaN, sky: NaN, blending: 0, exposure: NaN }
  const written = surfaceJournals.open()
  const t = untouched()
  return {
    /** What changed since the last look (`Touched`, the sight's own, written over by the next),
     *  the captures drawn at the exposure `exposure` reads — read only where a light blends it in;
     *  nothing at the first, which takes the scene as it stands. */
    take(rt: SightRuntime, exposure: () => number = unitExposure): Touched {
      const first = roots.list === undefined
      clearTouched(t)
      seeRoots(roots, rt.layout.selectionRoots, rt.layout.ranksEpoch ?? 0, t)
      if (written.size) seeSurfaces(roots, written, t)
      lookAtLights(lights, last, rt.lights.store, t)
      lookAtExposure(last, exposure, t)
      if (rt.bounce.skyEpoch !== last.sky && !first) t.all = true
      last.sky = rt.bounce.skyEpoch
      if (first) clearTouched(t)
      return t
    },
    dispose: () => surfaceJournals.close(written),
  }
}

/** What `createSceneSight` made. */
export type SceneSight = ReturnType<typeof createSceneSight>
