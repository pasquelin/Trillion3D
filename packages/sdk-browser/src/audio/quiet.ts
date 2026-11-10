/**
 * A call made once `seconds` passed since the last `touch` — with one timer however many touches
 * come meanwhile: a timer that fires early waits out what is left, so a touch at every frame arms
 * none of its own. Made once, it allocates nothing at a touch.
 */
export function quietAfter(seconds: number, quiet: () => void) {
  const wait = seconds * 1000
  let last = -Infinity,
    timer: ReturnType<typeof setTimeout> | undefined
  const fire = () => {
    const left = last + wait - performance.now()
    if (left > 0) return void (timer = setTimeout(fire, left))
    timer = undefined
    quiet()
  }
  return {
    /** Something happened now: the call waits `seconds` more. */
    touch() {
      last = performance.now()
      timer ??= setTimeout(fire, wait)
    },
    /** No call any more. */
    cancel() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
