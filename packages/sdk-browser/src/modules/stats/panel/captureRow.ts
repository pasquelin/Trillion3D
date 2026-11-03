import { make } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import { controlField, makeSelect, showChoices, type Choice } from './pick.ts'
import { DEFAULT_DEFINITION, DEFINITIONS, type Definition } from './snap.ts'

/** The snap's icon, drawn as text (`︎`: never as an emoji). */
const CAMERA = '\u{1F4F7}︎'

/** The capture's row of the panel's actions: the snap's button (`control.snap`) and the
 *  definition its picture is taken at (`control.definition`). */
export interface CaptureRow {
  line: HTMLElement
  snap: HTMLButtonElement
  definition: HTMLSelectElement
}

/** A definition as its choice reads: `720p`, or the canvas's own (`definition.native`). */
const definitionChoice = ({ labelOf }: PanelWords, definition: Definition): Choice => [
  String(definition),
  definition === 'native' ? labelOf('definition.native') : `${definition}p`,
]

/** Makes the capture's row, the default definition chosen. */
export function buildCapture(words: PanelWords): CaptureRow {
  const { word, labelOf } = words
  const snap = make('button', 't3s-ctl', `${CAMERA} ${labelOf('control.snap')}`)
  snap.type = 'button'
  snap.title = word('control.snap', 'hint')
  const definition = makeSelect(word('control.definition', 'hint'))
  showChoices(
    definition,
    DEFINITIONS.map((one) => definitionChoice(words, one)),
    String(DEFAULT_DEFINITION),
  )
  return { line: controlField(words, 'capture', snap, definition), snap, definition }
}

/** The definition chosen. */
const chosenDefinition = ({ definition }: CaptureRow): Definition =>
  definition.value === 'native' ? 'native' : (Number(definition.value) as Definition)

/**
 * The capture's row bound to `take` (a snap at the definition chosen): its button pressed while
 * the snap is taken — none taken twice at once —, a failure handed to `failed`.
 */
export function bindCapture(
  row: CaptureRow,
  take: (definition: Definition) => Promise<void>,
  failed: (error: unknown) => void,
) {
  row.snap.addEventListener('click', () => {
    if (row.snap.getAttribute('aria-pressed') === 'true') return
    row.snap.setAttribute('aria-pressed', 'true')
    take(chosenDefinition(row))
      .catch(failed)
      .finally(() => row.snap.setAttribute('aria-pressed', 'false'))
  })
}
