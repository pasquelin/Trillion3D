/**
 * A LIGHT WHOSE PROGRAMS STILL COMPILE STAYS AS IT WAS UNTIL THEY LANDED: one added is outside the
 * light store, one changed keeps the record it had, and the image goes on with the lit program in
 * place, no frame held — as an object waits for its classes
 * (`../placement/append/classGate.ts`) and a record written in place for its own
 * (`../materials/table/materialHold.ts`). The host reads the light as it wrote it.
 */
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import type { SceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { validateSceneLight } from '../../../sdk-core/src/scene/light/validate.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'

type Patch = Partial<Omit<SceneLight, 'id'>>

/** What of a light decides the programs it brings (`lightProgramsLand`): a write that moves none of
 *  it — a place, a strength — asks nothing. */
const ASKS = [
  'castsShadow',
  'contactShadowLength',
  'contactShadowCastingIntensity',
  'contactShadowNonCastingIntensity',
  'lightPattern',
] as const satisfies readonly (keyof SceneLight)[]
const movesAsks = (light: SceneLight, patch: Patch) =>
  ASKS.some((field) => field in patch && patch[field] !== light[field])

/** The lights held and how a write goes to the store or waits: `held`, `written`, `put`
 *  (`createLightHold`, whose arguments these are). */
function heldWrites(
  store: () => SceneLightStore,
  lands: (light: SceneLight, ended: () => void) => boolean,
  notify: () => void,
) {
  /** What each held light was written with since the store took it, all of one it does not hold yet;
   *  `anew`, a record that takes the place of the store's whole. */
  const held = new Map<string, { patch: Patch; anew: boolean }>()
  /** The light `id` as the host wrote it, `patch` over it. */
  const written = (id: string, patch?: Patch) => {
    const waiting = held.get(id)
    return {
      ...(waiting?.anew ? {} : store().light(id)),
      ...waiting?.patch,
      ...patch,
      id,
    } as SceneLight
  }
  /** The store given `patch` for the light `id`; whether it changed. */
  const write = (id: string, patch: Patch, anew: boolean) => {
    if (store().light(id)) {
      if (!anew) return store().set(id, patch)
      store().replace({ ...patch, id } as SceneLight)
    } else store().add({ ...patch, id } as SceneLight)
    return true
  }
  /** Each held light whose programs landed, written. */
  const release = () => {
    let changed = false
    for (const [id, { patch, anew }] of held) {
      if (lands(written(id), release)) continue
      held.delete(id)
      changed = write(id, patch, anew) || changed
    }
    if (changed) notify()
  }
  /** `patch` written to the light `id`, or held with what it was held from; `anew`, it takes the
   *  place of the light's whole record. */
  const put = (id: string, patch: Patch, anew = false) => {
    const waiting = anew ? undefined : held.get(id),
      light = anew ? ({ ...patch, id } as SceneLight) : written(id, patch),
      whole = waiting ? { ...waiting.patch, ...patch } : patch,
      replaces = anew || !!waiting?.anew
    if (lands(light, release)) {
      validateSceneLight(light)
      held.set(id, { patch: structuredClone(whole), anew: replaces })
      return
    }
    const changed = write(id, whole, replaces)
    held.delete(id)
    if (changed) notify()
  }
  return { held, written, put }
}

/** The writes of lights over `store`. `lands` starts the programs an image with a light binds: whether
 *  one still compiles, `ended` then called once it landed or was refused. `notify`, told of each write that
 *  changed the store. */
export function createLightHold(
  store: () => SceneLightStore,
  lands: (light: SceneLight, ended: () => void) => boolean,
  notify: () => void,
) {
  const { held, written, put } = heldWrites(store, lands, notify)
  return {
    add(light: SceneLight) {
      const { id } = light
      if (held.has(id) || store().light(id))
        throw new EngineError('DUPLICATE_SCENE_LIGHT', `light ${id} already present`, { id })
      put(id, light)
    },
    set(id: string, patch: Patch) {
      // Unknown: the store's own refusal.
      if (!held.has(id) && !store().light(id)) store().set(id, patch)
      const light = held.has(id) ? undefined : store().light(id)
      if (!light || movesAsks(light, patch)) put(id, patch)
      else if (store().set(id, patch)) notify()
    },
    /** The light of `light.id`, there already, given this record whole: no member of its former one
     *  survives. */
    replace(light: SceneLight) {
      const { id } = light
      // Unknown: the store's own refusal.
      if (!held.has(id) && !store().light(id)) store().replace(light)
      put(id, light, true)
    },
    remove(id: string) {
      if (held.delete(id) && !store().light(id)) return
      store().remove(id)
      notify()
    },
    /** The ids of the lights, in add order, the held ones the store lacks last. */
    get ids() {
      const { ids } = store()
      return held.size ? [...ids, ...[...held.keys()].filter((id) => !store().light(id))] : ids
    },
    /** The light `id` as the host wrote it, none where there is none. */
    light: (id: string) => (held.has(id) ? written(id) : store().light(id)),
  }
}
