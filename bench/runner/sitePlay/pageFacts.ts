// What the play reads of an example page before it opens it: the words its controls wear, so one is
// pressed by its key, and the camera its world drives, so a turn drags the length of a full turn.
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** A dictionary of the examples' words (`examples/i18n/<lang>.json`), as the site's kit reads it. */
type Words = { readonly [key: string]: string | Words }

/** The word at `path` of `words` (a dictionary read from its JSON), `undefined` where it has
 *  none. */
function wordAt(words: unknown, path: readonly string[]): string | undefined {
  let node = words as string | Words | undefined
  for (const part of path) node = typeof node === 'object' && node !== null ? node[part] : undefined
  return typeof node === 'string' ? node : undefined
}

/** `lightIntensity` → `Light intensity`: a key humanised, as the kit shows a control with no word. */
const humanised = (key: string) => {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * The label the site's kit gives the control `key` of the example `id` (`site/examples/kit/
 * controls.ts`, `labelFor`): the example's word for it in `words` (`<id>.controls.<key>`); else, for
 * a numbered key (`lamp2`), the word for its stem and the number; else the key humanised.
 */
export function controlLabel(words: unknown, id: string, key: string) {
  const [, stem = '', number] = /^(.*?)(\d+)$/.exec(key) ?? []
  const numbered = number && wordAt(words, [id, 'controls', stem])
  return (
    wordAt(words, [id, 'controls', key]) ?? (numbered ? `${numbered} ${number}` : humanised(key))
  )
}

/** The drag of a full turn, in heights of the canvas, of each camera control a page's world names
 *  (`createWorld(…, { controls })`): an orbit turns 2π a canvas height (`rotateSpeed` 1,
 *  `orbitControls.ts`), a person's head π (`look.ts`, `lookSpeed` unset). */
const FULL_TURN_HEIGHTS: Readonly<Record<string, number>> = { orbit: 1, firstPerson: 2 }

/** The camera control the page `source` makes its world with, and the drag of a full turn with
 *  it in canvas heights; `heights` `null` for a control a drag does not turn a known amount, or
 *  none named. */
export function pageCamera(source: string) {
  const control = /createWorld\([^)]*?\bcontrols:\s*'(\w+)'/s.exec(source)?.[1] ?? null
  return { control, heights: control ? (FULL_TURN_HEIGHTS[control] ?? null) : null }
}

/** The moves a turn's second is cut into: one a refresh of a 120 Hz display. */
const TURN_MOVES = 120
/** The pixels a stroke keeps from the view's edges, so every move lands on the canvas. */
export const EDGE_PX = 8

/**
 * A drag of `length` CSS pixels leftwards over the view `box`, in strokes that each stay on it: as
 * few as its width allows, of one length, each from the right edge (`from`) to `to`, in `moves`
 * of the turn's `TURN_MOVES`. Between two strokes the button is up, so nothing turns back.
 */
export function turnStrokes(length: number, box: { x: number; width: number }) {
  const room = box.width - 2 * EDGE_PX
  const count = Math.max(1, ceilDiv(length, room))
  const from = box.x + box.width - EDGE_PX
  const moves = Math.max(1, Math.round(TURN_MOVES / count))
  return Array.from({ length: count }, () => ({ from, to: from - length / count, moves }))
}
