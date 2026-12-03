/**
 * THE PAGE'S AUDIO (`session/host/families.ts`, `pageAudio`): the page's one `AudioContext` and
 * the decoding of a sound file on it, a small chunk of its own that is no module's. `loader.sound`
 * fetches it alone, whatever its worlds' audio module says, and the audio module's code
 * (`modules/audio/audioCode.ts`) reads it to mix the worlds' sounds: one context for both, counted
 * by one set of holds.
 */

/** The page's one context, made by its first sound or file decoded; every world mixes into it. */
let made: AudioContext | null = null
/** How many worlds' sounds hold the page's context now (`heldPageContext`). */
let holders = 0
/** Stops listening for the gestures that wake the page's context, while it listens. */
let stopWaking: (() => void) | null = null
/** What lets go with the page's context once it is closed (`onPageAudioClose`). */
let closed: (() => void) | null = null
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

/** What the audio module's code lets go when the page's context closes: what it made for that
 *  context alone (its reverb tails). */
export function onPageAudioClose(then: () => void) {
  closed = then
}

/** A world's sound's hold on the page's context (`heldPageContext`). */
export interface PageContextHold {
  /** The page's one context, which the world's sound mixes into. */
  readonly context: AudioContext
  /** Lets go of it, once. `closeAfter` — the world's audio module stopped, what it stopped fading
   *  out over so many seconds — closes it then, where no world's sound held it again meanwhile;
   *  `null` — a world disposed — leaves it open. */
  letGo(closeAfter: number | null): void
}

/** The holds taken so far: a close timed before the latest one is dropped. */
let taken = 0
/** The decodes under way on the page's context (`decodeSound`), which a close waits for. */
let decoding = 0
/** Whether a close came due while a decode held the context: done as the last one ends. */
let closeDue = false

/** The page's context closed and let go, its gestures no longer listened for, and what the audio's
 *  code made for it let go with it (`onPageAudioClose`). */
function close(context: AudioContext) {
  made = null
  stopWaking?.()
  closed?.()
  void context.close()
}

/**
 * The page's one context, held by a world's sound (`WorldAudio`) until it lets it go. The last
 * hold let go by a world's audio module stopping closes it once what it stopped faded out — a
 * browser allows a page few contexts, and one open keeps the audio device; closed at once, the
 * fades would never be heard, a click — unless a world's sound held it again meanwhile, and after
 * the decodes under way (`decodeSound`): the next sound or file decoded after the close makes a
 * new one. A hold let go by a world disposed leaves
 * it open, as it always was.
 */
export function heldPageContext(): PageContextHold {
  const context = pageAudioContext()
  holders++
  taken++
  closeDue = false
  return {
    context,
    letGo(closeAfter) {
      if (--holders > 0 || closeAfter === null) return
      const asked = taken
      setTimeout(() => {
        if (asked !== taken) return
        if (decoding > 0) closeDue = true
        else close(context)
      }, closeAfter * 1000)
    },
  }
}

/** The samples of an audio file's bytes (WAV, Ogg, MP3, every format the browser reads), decoded
 *  on the page's one context, which the decode holds while it runs: a close that came due
 *  meanwhile is done as the last decode ends, never under it. */
export async function decodeSound(bytes: ArrayBuffer) {
  const context = pageAudioContext()
  decoding++
  try {
    return await context.decodeAudioData(bytes)
  } finally {
    if (--decoding === 0 && closeDue) {
      closeDue = false
      close(context)
    }
  }
}
