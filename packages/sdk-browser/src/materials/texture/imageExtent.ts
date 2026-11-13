import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
/**
 * The size of a texture's picture in pixels, as the GPU copies it: a video's frame size
 * (`videoWidth`), not the box its element is laid out in (`width`, zero unless set), and a
 * video frame's display size; anything else by its `width` and `height`. At least one pixel each
 * way, so a video not yet playing still has a texture to hold its first frame.
 */
export function pictureSize(image: unknown): [number, number] {
  const [width, height] = pictureExtent(image)
  return [Math.max(1, width), Math.max(1, height)]
}

/** The size of a picture as `pictureSize` reads it, zero where it holds no pixels: an image not
 *  decoded yet, a canvas of no size. */
export function pictureExtent(image: unknown): [number, number] {
  const picture = image as {
    videoWidth?: number
    videoHeight?: number
    displayWidth?: number
    displayHeight?: number
    naturalWidth?: number
    naturalHeight?: number
    width?: number
    height?: number
  } | null
  const width =
      picture?.videoWidth ?? picture?.displayWidth ?? picture?.naturalWidth ?? picture?.width ?? 0,
    height =
      picture?.videoHeight ??
      picture?.displayHeight ??
      picture?.naturalHeight ??
      picture?.height ??
      0
  return [width, height]
}

/** `HTMLMediaElement.HAVE_CURRENT_DATA`, written in the clear: this table is also read from Node. */
const HAVE_CURRENT_DATA = 2

/** Whether a picture is a video that holds no frame for its current position, which a copy of it refuses. */
export function videoWithoutFrame(image: unknown) {
  const video = image as { readyState?: number; videoWidth?: number } | null | undefined
  const readyState = video?.readyState
  return (
    readyState !== undefined && !(readyState >= HAVE_CURRENT_DATA && (video?.videoWidth ?? 0) > 0)
  )
}

/** Where a texture's picture stands: none given (`absent`), still loading, ready to copy — a
 *  picture that has loaded, a bitmap or a canvas with a size, a video with a frame —, or failed for
 *  good. Raw texels in memory are read by their own gate (`texelsRefusal`). */
export type PictureState = 'absent' | 'loading' | 'decoded' | 'failed'

export function pictureState(image: unknown): PictureState {
  const picture = image as {
    complete?: boolean
    currentSrc?: string
    naturalWidth?: number
    src?: string
    readyState?: number
    width?: number
  } | null
  if (!picture) return 'absent'
  // A video holds a frame once it has data for the current position.
  if (picture.readyState !== undefined) return videoWithoutFrame(picture) ? 'loading' : 'decoded'
  // A picture element completes with a width, or with none when it failed; one that has no source yet is complete with none too, and has nothing to wait for.
  if (picture.complete !== undefined) {
    if (!picture.complete) return 'loading'
    if ((picture.naturalWidth ?? 0) > 0) return 'decoded'
    return picture.src || picture.currentSrc ? 'failed' : 'absent'
  }
  // A bitmap or a canvas is made: it holds a frame when it has a size.
  return (picture.width ?? 0) > 0 ? 'decoded' : 'failed'
}

/** What the loading of a picture element tells: `load` for a picture, `loadeddata` for a video's
 *  first frame, `error` for one that failed. */
const LANDINGS = ['load', 'loadeddata', 'error'] as const

/** A picture element that tells as it lands (`HTMLImageElement`, `HTMLVideoElement`). */
type Telling = {
  addEventListener?(
    type: (typeof LANDINGS)[number],
    listener: () => void,
    options: { signal: AbortSignal },
  ): void
}

/** A texture as a picture's landing writes it: its picture, and its `needsUpdate` where it is the
 *  world's (`Texture`). */
type Shown = { readonly image: unknown; needsUpdate?: boolean }

/** The textures each loading element is heard for, held weakly: one hearing an element. */
const hearings = new WeakMap<object, Set<WeakRef<Shown>>>()

/**
 * Hears the picture of `texture` while it loads, where its loading is seen: its landing — loaded,
 * a video's first frame, or failed — is a write of every texture heard showing it (`needsUpdate`),
 * so whatever draws it — a material, the sky module's backdrop, a toon profile — shows it, or says
 * it failed, as it lands, and no view is drawn meanwhile to look whether it has. One hearing an
 * element however many textures show it and however often it is asked — a picture given later
 * (`texture.image = …`), a clone, a texture made by hand —, gone once it lands. A picture not
 * loading asks nothing. The textures are held weakly.
 */
export function hearPictureLoad(texture: Shown) {
  const element = texture.image as (Telling & object) | null
  if (pictureState(element) !== 'loading' || typeof element?.addEventListener !== 'function') return
  let heard = hearings.get(element)
  if (!heard) {
    const textures = new Set<WeakRef<Shown>>()
    hearings.set(element, (heard = textures))
    const done = new AbortController()
    const landed = () => {
      done.abort(ABANDONED)
      hearings.delete(element)
      for (const held of textures) {
        const live = held.deref()
        if (live) live.needsUpdate = true
      }
    }
    for (const type of LANDINGS) element.addEventListener(type, landed, { signal: done.signal })
  }
  for (const held of heard) if (held.deref() === texture) return
  heard.add(new WeakRef(texture))
}
