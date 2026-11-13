import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { nextFrame } from '../../frame/scheduling.ts'

/** What a live video texture needs of its element: a frame clock, or its play state. */
type VideoClock = Pick<HTMLVideoElement, 'paused' | 'ended' | 'addEventListener'> &
  Partial<Pick<HTMLVideoElement, 'removeEventListener'>> & {
    requestVideoFrameCallback?: HTMLVideoElement['requestVideoFrameCallback']
  }

/** The textures showing one element, held weakly, and the one loop and the two listeners that move them. */
type Follow = { textures: WeakRef<Texture>[]; stop(): void }

/** The follow of each element shown: one however many textures show it. */
const follows = new WeakMap<VideoClock, Follow>()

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
    follow = follows.get(video)
  if (follow) return void follow.textures.push(held)
  startFollow(video, held, frameWait)
}

function startFollow(
  video: VideoClock,
  first: WeakRef<Texture>,
  frameWait: (callback: () => void) => unknown,
) {
  let waiting = false
  const follow: Follow = {
    textures: [first],
    stop() {
      follows.delete(video)
      video.removeEventListener?.('play', watch)
      video.removeEventListener?.('loadeddata', loaded)
    },
  }
  /** Moves every texture still held, those let go dropped in place; false once none is, the
   *  follow stopped. */
  const move = () => {
    const { textures } = follow
    let kept = 0
    for (const texture of textures) {
      const live = texture.deref()
      if (!live) continue
      live.needsUpdate = true
      textures[kept++] = texture
    }
    if (kept !== textures.length) textures.length = kept
    if (kept) return true
    follow.stop()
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
  // Its first frame, which a video not played shows with no frame clock.
  const loaded = () => void move()
  follows.set(video, follow)
  video.addEventListener('play', watch)
  video.addEventListener('loadeddata', loaded)
  watch()
}
