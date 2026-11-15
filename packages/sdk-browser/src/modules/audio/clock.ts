/**
 * THE WORLD'S SOUND CLOCK, in seconds: the audio hardware's time (`AudioContext.currentTime`) since
 * the world's first sound, times the listener's `timeScale` and the world's clock's dilation,
 * standing still while either is paused. A change of pace or pause takes effect from the moment it
 * is made: the time already lived is kept.
 * It stands still too until the page is first touched, the browser holding every context till then.
 */
export function createClock(context: BaseAudioContext) {
  let base = 0,
    since = context.currentTime,
    scale = 1,
    paused = false
  const time = () => base + (paused ? 0 : (context.currentTime - since) * scale)
  return {
    time,
    /** Paused or not, at `timeScale` from now. */
    set(pause: boolean, timeScale: number) {
      base = time()
      since = context.currentTime
      paused = pause
      scale = timeScale
    },
  }
}
