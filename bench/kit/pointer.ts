/**
 * A click told from a drag, as the site's kit tells it (`site/examples/kit/pointer.ts`): the page's
 * canvas listens to the presses a scenario replays (`events` of a segment, `../dawn/runs/scenario.ts`),
 * which carry their point on the canvas as a browser's do.
 */

/** What a click reads of a pointer event: where on the canvas, and whether it is the first finger. */
export type Press = { offsetX: number; offsetY: number; isPrimary: boolean; button: number }

/**
 * Calls `click(event)` on the release of a press that did not drag: the same first pointer went
 * down and up within `slop` pixels, with the main button. Releasing a drag clicks nothing, nor does
 * a second finger: no release but the first finger's counts.
 */
export function onClick(
  canvas: {
    addEventListener(type: 'pointerdown' | 'pointerup', listener: (event: Press) => void): void
  },
  click: (event: Press) => void,
  slop = 3,
) {
  let down: [number, number] | null = null
  canvas.addEventListener(
    'pointerdown',
    (event) =>
      (down = event.isPrimary && event.button === 0 ? [event.offsetX, event.offsetY] : null),
  )
  canvas.addEventListener('pointerup', (event) => {
    const start = down
    down = null
    if (!start || !event.isPrimary) return
    const [dx, dy] = [event.offsetX - start[0], event.offsetY - start[1]]
    if (dx * dx + dy * dy <= slop * slop) click(event)
  })
}
