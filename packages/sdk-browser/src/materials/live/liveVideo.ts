import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { nextFrame } from '../../frame/scheduling.ts'

/** What a live video texture needs of its element: a frame clock, or its play state. */
type VideoClock = Pick<HTMLVideoElement, 'paused' | 'ended' | 'addEventListener'> & {
  requestVideoFrameCallback?: HTMLVideoElement['requestVideoFrameCallback']
}

/**
 * Makes a video texture LIVE: each new frame the video presents moves the texture's
 * picture (`needsUpdate`), which the materials that wear it hear — their entry repainted in place,
 * the frame copied into the texture the session already holds, no session reopened. The frame
 * clock is the video's own (`requestVideoFrameCallback`); without it, one copy per display frame
 * while the video plays, resumed by `play`. A paused or ended video asks for nothing, so a still
 * scene does no work. The loop holds the texture weakly: a texture the page let go stops it.
 */
export function followVideoFrames(
  texture: Texture,
  video: VideoClock,
  frameWait: (callback: () => void) => unknown = (callback) => void nextFrame().then(callback),
) {
  const held = new WeakRef(texture)
  let waiting = false
  const frame = () => {
    waiting = false
    const live = held.deref()
    if (!live) return
    live.needsUpdate = true
    watch()
  }
  const watch = () => {
    if (waiting) return
    if (video.requestVideoFrameCallback) {
      waiting = true
      video.requestVideoFrameCallback(frame)
    } else if (!video.paused && !video.ended) {
      waiting = true
      frameWait(frame)
    }
  }
  video.addEventListener('play', watch)
  // Its first frame, which a video not played shows with no frame clock.
  video.addEventListener('loadeddata', () => {
    const live = held.deref()
    if (live) live.needsUpdate = true
  })
  watch()
}

/** What a picture element tells as it loads (`HTMLImageElement`). */
type LoadingPicture = {
  readonly complete?: boolean
  addEventListener?(type: 'load', listener: () => void, options: { once: true }): void
}

/**
 * A picture element given while it still loads: its `load` is a write of the texture
 * (`needsUpdate`), as a video's first frame is (`followVideoFrames`), so whatever draws it — a
 * material, the sky module's backdrop — is told when it can, and no view is drawn again meanwhile
 * to look whether it has. A picture already loaded, a bitmap or a canvas asks nothing. The texture
 * is held weakly.
 */
export function followPictureLoad(texture: Texture, picture: unknown) {
  const element = picture as LoadingPicture | null
  if (element?.complete !== false || typeof element.addEventListener !== 'function') return
  const held = new WeakRef(texture)
  const loaded = () => {
    const live = held.deref()
    if (live) live.needsUpdate = true
  }
  element.addEventListener('load', loaded, { once: true })
}
