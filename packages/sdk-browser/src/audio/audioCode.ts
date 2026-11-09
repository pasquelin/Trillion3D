/**
 * THE AUDIO FAMILY (`session/host/families.ts`, `audio`): a chunk of its own in the CDN bundle,
 * fetched by the first sound a world plays or the first file decoded (`loader.sound`) — a page that
 * plays none downloads none. It holds the page's one `AudioContext`, made then, and each world's
 * sound (`WorldAudio`).
 */
export { WorldAudio } from './runtime.ts'

/** The page's one context, made by its first sound; every world mixes into it. */
let made: AudioContext | null = null
/** What a page does that lets a browser start its sound. */
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const

/**
 * The page's one `AudioContext`. A browser makes it suspended until the page is first touched: the
 * first press, key or touch anywhere on the page resumes it, the engine listening for that once.
 */
export function pageAudioContext() {
  if (made) return made
  const context = (made = new AudioContext({ latencyHint: 'interactive' }))
  if (context.state === 'running' || typeof addEventListener !== 'function') return context
  const wake = () => {
    void context.resume()
    for (const gesture of GESTURES) removeEventListener(gesture, wake, true)
  }
  for (const gesture of GESTURES) addEventListener(gesture, wake, true)
  return context
}

/** The samples of an audio file's bytes (WAV, Ogg, MP3, every format the browser reads), decoded
 *  on the page's one context. */
export const decodeSound = (bytes: ArrayBuffer) => pageAudioContext().decodeAudioData(bytes)
