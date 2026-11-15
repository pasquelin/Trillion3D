/**
 * THE AUDIO FAMILY (`session/host/families.ts`, `audio`): a chunk of its own in the CDN bundle,
 * fetched by the first sound a world plays or the first file decoded (`loader.sound`) — a page that
 * plays none downloads none. It holds the page's one `AudioContext`, made then, and each world's
 * sound (`WorldAudio`).
 */
export { WorldAudio } from './runtime.ts'

/** The page's one context, made by its first sound; every world mixes into it. */
let made: AudioContext | null = null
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
  const woken = () => {
    if (context.state !== 'running') return
    for (const gesture of GESTURES) removeEventListener(gesture, wake, true)
  }
  const wake = () => void context.resume().then(woken, woken)
  for (const gesture of GESTURES) addEventListener(gesture, wake, true)
  return context
}

/** The samples of an audio file's bytes (WAV, Ogg, MP3, every format the browser reads), decoded
 *  on the page's one context. */
export const decodeSound = (bytes: ArrayBuffer) => pageAudioContext().decodeAudioData(bytes)
