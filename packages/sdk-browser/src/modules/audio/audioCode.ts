/**
 * THE AUDIO FAMILY (`session/host/families.ts`, `audio`): a chunk of its own in the CDN bundle,
 * fetched by the first sound a world plays or the first file decoded (`loader.sound`) — a page that
 * plays none downloads none. It holds the page's one `AudioContext`, made then, and each world's
 * sound (`WorldAudio`).
 */
import { forgetTails } from './reverbTail.ts'

export { WorldAudio } from './runtime.ts'

/** The page's one context, made by its first sound; every world mixes into it. */
let made: AudioContext | null = null
/** How many worlds' sounds hold the page's context now (`heldPageContext`). */
let holders = 0
/** Stops listening for the gestures that wake the page's context, while it listens. */
let stopWaking: (() => void) | null = null
/** What a page does that lets a browser start its sound: the HTML activation events — a key, a
 *  mouse press, and on a touch screen the release (a touch's `pointerdown` counts for nothing). */
const GESTURES = ['pointerup', 'touchend', 'keydown', 'mousedown'] as const

/**
 * The page's one `AudioContext`. A browser makes it suspended until the page is first touched: each
 * gesture anywhere on the page asks it to resume, the engine listening until one really ran it — a
 * gesture the browser did not count leaves it held, and the next one asks again.
 */
export function pageAudioContext() {
  if (made) return made
  const context = (made = new AudioContext({ latencyHint: 'interactive' }))
  if (context.state === 'running' || typeof addEventListener !== 'function') return context
  const stop = () => {
    for (const gesture of GESTURES) removeEventListener(gesture, wake, true)
    stopWaking = null
  }
  const woken = () => {
    if (context.state === 'running') stop()
  }
  const wake = () => void context.resume().then(woken, woken)
  for (const gesture of GESTURES) addEventListener(gesture, wake, true)
  stopWaking = stop
  return context
}

/** A world's sound's hold on the page's context (`heldPageContext`). */
export interface PageContextHold {
  /** The page's one context, which the world's sound mixes into. */
  readonly context: AudioContext
  /** Lets go of it, once: `closing` — the world's audio module stopped — closes it where no other
   *  world's sound holds it; a world disposed leaves it open. */
  letGo(closing: boolean): void
}

/**
 * The page's one context, held by a world's sound (`WorldAudio`) until it lets it go. The last
 * hold let go by a world's audio module stopping closes it — a browser allows a page few contexts,
 * and one open keeps the audio device —, the gestures no longer listened for and the reverb tails
 * drawn at its rate let go with it: the page then holds no context, and its next sound or file
 * decoded makes a new one. A hold let go by a world disposed leaves it open, as it always was.
 */
export function heldPageContext(): PageContextHold {
  const context = pageAudioContext()
  holders++
  return {
    context,
    letGo(closing) {
      if (--holders > 0 || !closing || made !== context) return
      made = null
      stopWaking?.()
      forgetTails()
      void context.close()
    },
  }
}

/** The samples of an audio file's bytes (WAV, Ogg, MP3, every format the browser reads), decoded
 *  on the page's one context. */
export const decodeSound = (bytes: ArrayBuffer) => pageAudioContext().decodeAudioData(bytes)
