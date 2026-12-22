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

/** The writes of lights over `store`. `lands` starts the programs an image with a light binds: whether
 *  one still compiles, `written` then called once it ended. `notify`, told of each write that
 *  changed the store. */
export function createLightHold(
  store: () => SceneLightStore,
  lands: (light: SceneLight, ended: () => void) => boolean,
  notify: () => void,
) {
  /** What each held light was written with since the store took it, all of one it does not hold yet. */
  const held = new Map<string, Patch>()
  /** The light `id` as the host wrote it, `patch` over it. */
  const written = (id: string, patch?: Patch) =>
    ({ ...store().light(id), ...held.get(id), ...patch, id }) as SceneLight
  /** The store given `patch` for the light `id`; whether it changed. */
  const write = (id: string, patch: Patch) => {
    if (store().light(id)) return store().set(id, patch)
    store().add({ ...patch, id } as SceneLight)
    return true
  }
  /** Each held light whose programs landed, written. */
  const release = () => {
    let changed = false
    for (const [id, patch] of held) {
      if (lands(written(id), release)) continue
      held.delete(id)
      changed = write(id, patch) || changed
    }
    if (changed) notify()
  }
  /** `patch` written to the light `id`, or held with what it was held from. */
  const put = (id: string, patch: Patch) => {
    const light = written(id, patch)
    const whole = held.has(id) ? { ...held.get(id), ...patch } : patch
    if (lands(light, release)) {
      validateSceneLight(light)
      held.set(id, structuredClone(whole))
      return
    }
    const changed = write(id, whole)
    held.delete(id)
    if (changed) notify()
  }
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
      put(id, patch)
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
