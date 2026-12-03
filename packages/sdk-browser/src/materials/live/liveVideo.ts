import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { nextFrame } from '../../frame/scheduling.ts'

/** What a live video texture needs of its element: a frame clock, or its play state. */
type VideoClock = Pick<HTMLVideoElement, 'paused' | 'ended' | 'addEventListener'> & {
  requestVideoFrameCallback?: HTMLVideoElement['requestVideoFrameCallback']
}

/** The textures showing each element followed, held weakly: one follow however many show it. */
const follows = new WeakMap<VideoClock, WeakRef<Texture>[]>()

/**
 * Makes a video texture LIVE: each new frame the video presents moves the texture's
 * picture (`needsUpdate`), which the materials that wear it hear — their entry repainted in place,
 * the frame copied into the texture the session already holds, no session reopened. The frame
 * clock is the video's own (`requestVideoFrameCallback`); without it, one copy per display frame
 * while the video plays, resumed by `play`. A paused or ended video asks for nothing, so a still
 * scene does no work. An element shown by several textures is followed once, its textures held
 * weakly: a texture the page let go is dropped, and the last one gone takes the listeners off.
 */
export function followVideoFrames(
  texture: Texture,
  video: VideoClock,
  frameWait: (callback: () => void) => unknown = (callback) => void nextFrame().then(callback),
) {
  const held = new WeakRef(texture),
    textures = follows.get(video)
  if (textures) return void textures.push(held)
  startFollow(video, held, frameWait)
}

function startFollow(
  video: VideoClock,
  first: WeakRef<Texture>,
  frameWait: (callback: () => void) => unknown,
) {
  let waiting = false
  const textures = [first],
    listening = new AbortController()
  /** Moves every texture still held, those let go dropped in place; false once none is, the
   *  follow stopped and its listeners taken off. */
  const move = () => {
    let kept = 0
    for (let i = 0; i < textures.length; i++) {
      const live = textures[i].deref()
      if (!live) continue
      live.needsUpdate = true
      textures[kept++] = textures[i]
    }
    if (kept !== textures.length) textures.length = kept
    if (kept) return true
    // A stopped follow's frame landing late leaves a newer follow of the element its place.
    if (follows.get(video) === textures) follows.delete(video)
    listening.abort(ABANDONED)
    return false
  }
  const frame = () => {
    waiting = false
    if (move()) watch()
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
  follows.set(video, textures)
  const { signal } = listening
  video.addEventListener('play', watch, { signal })
  // Its first frame, which a video not played shows with no frame clock.
  video.addEventListener('loadeddata', () => void move(), { signal })
  watch()
}
