import type { HostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import { resolveHostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import { refusal } from '../../../../sdk-core/src/contracts/nameMatch.ts'

/**
 * The pictures a host registered for the rectangle lights, by the id a light names them with (`SceneLight.sourceTexture`): an image
 * the engine can copy to a texture (an `ImageBitmap`, a canvas). Registering an id again with another image replaces it: the lights
 * that name it are drawn again into the atlas; the same image object registered again changes nothing. `version` rises with each
 * picture registered, replaced or forgotten — the lights' slots follow it —, not with a refresh, which moves no slot.
 * A refresh is held by the picture's id, resolved as it is handed over: one an image no atlas drew meanwhile — the rect light pictures
 * module off — holds no image the host replaced or forgot.
 */
export function createRectLightImages() {
  const held = new Map<string, HostImage>()
  let version = 0
  const refreshed = new Set<string>()
  /** The list `takeRefreshed` hands over, written in place by each call, and its writer. */
  const taken: HostImage[] = []
  const take = (id: string) => void taken.push(held.get(id)!)
  return {
    get: (id: string) => held.get(id),
    /** Registers `image` as picture `id`, or forgets the picture with `null`.
     *  @throws TypeError when `image` is not an image with a width and a height. */
    set(id: string, image: HostImage | null) {
      if (typeof id !== 'string' || !id)
        return refusal('setRectLightTexture')('the picture id must be a name')
      const next = resolveHostImage(image, refusal('setRectLightTexture'), 'the picture')
      if (held.get(id) === next) return
      if (next) held.set(id, next)
      else held.delete(id)
      // Another picture, or none, is drawn anew or not at all: a refresh of the one it replaces is moot.
      refreshed.delete(id)
      version++
    },
    /** The picture `id` changed in place (a canvas drawn into, a video frame): the atlas draws it
     *  again at the next image, into the place it holds. Whether a picture is registered as `id`. */
    refresh(id: string) {
      if (!held.has(id)) return false
      refreshed.add(id)
      return true
    },
    /** The pictures refreshed since the last call, as registered now, handed over once: one list
     *  written in place by each call, read before the next. */
    takeRefreshed(): readonly HostImage[] {
      taken.length = 0
      refreshed.forEach(take)
      refreshed.clear()
      return taken
    },
    /** Rises with each picture registered, replaced or forgotten. */
    get version() {
      return version
    },
  }
}

/** The pictures a host registered for the rectangle lights. */
export type RectLightImages = ReturnType<typeof createRectLightImages>
