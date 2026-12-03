import { fill, make, setClass } from './dom.ts'
import type { PanelWords } from './panelWords.ts'

/** One choice of a select: its value, its text, whether it is greyed, its hint. */
export type Choice = readonly [value: string, text: string, greyed?: boolean, hint?: string]

/** Choices shown under one label (an `<optgroup>`), `hint` its title. */
interface ChoiceGroup {
  readonly label: string
  readonly hint: string
  readonly choices: readonly Choice[]
}

/** What a select lists: choices, and groups of them. */
export type Listed = Choice | ChoiceGroup

/** What each select lists: its options are made again only when it changed. */
const SHOWN = new WeakMap<HTMLSelectElement, readonly Listed[]>()

/** Whether two lists say the same, group by group and choice by choice. */
const sameList = (a: readonly Listed[], b: readonly Listed[]): boolean =>
  a.length === b.length &&
  a.every((one, i) => {
    const other = b[i]
    if ('label' in one)
      return (
        'label' in other &&
        one.label === other.label &&
        one.hint === other.hint &&
        sameList(one.choices, other.choices)
      )
    return (
      !('label' in other) &&
      one.length === other.length &&
      one.every((field, j) => field === other[j])
    )
  })

/** The value of a select's first choice, none chosen: the engine's own, or the panel's
 *  (`autoChoice`). */
export const AUTO = 'auto'

/** The first choice of the control `id`, none chosen (`AUTO`): its words (`control.<id>Auto`),
 *  filled with `values`. */
export const autoChoice = (
  { word, labelOf }: PanelWords,
  id: string,
  values: Readonly<Record<string, string | number>> = {},
): Choice => [
  AUTO,
  fill(labelOf(`control.${id}Auto`), values),
  false,
  fill(word(`control.${id}Auto`, 'hint'), values),
]

/** The list `make` gives for `key`, kept till another key is asked: a tick that asks the same key
 *  gets the same list, which `showChoices` shows without comparing it. */
export function keptList<K>(make: (key: K) => readonly Listed[]) {
  let kept: { key: K; list: readonly Listed[] } | null = null
  return (key: K) => {
    if (!kept || kept.key !== key) kept = { key, list: make(key) }
    return kept.list
  }
}

/** A select of the panel's controls, `hint` its title. */
export function makeSelect(hint: string) {
  const select = make('select', 't3s-ctl t3s-sel')
  select.title = hint
  return select
}

/** A switch of the panel's controls: a pill whose knob says it is on (`aria-pressed`), named
 *  `label`, `hint` its title. */
export function makeSwitch(label: string, hint: string) {
  const button = make('button', 't3s-switch')
  button.type = 'button'
  button.title = hint
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-pressed', 'false')
  return button
}

/** A control row's class: a summary line's pattern. */
const FIELD = 't3s-line t3s-field'

/** A row of the panel's controls, as a summary line reads: `label` left, its `controls` right as
 *  its value, `hint` its title; last in its value a dash (`t3s-none`), shown in the controls' place
 *  while the row does not apply here (`fieldApplies`). */
function makeField(label: string, hint: string, ...controls: HTMLElement[]) {
  const line = make('div', FIELD)
  line.title = hint
  const value = make('span')
  const dash = make('span', 't3s-none', '—')
  dash.hidden = true
  for (const control of controls) value.append(control)
  value.append(dash)
  line.append(make('span', '', label), value)
  return line
}

/** The row of the control `id` (`makeField`), named and hinted by its words (`control.<id>`). */
export const controlField = (
  { word, labelOf }: PanelWords,
  id: string,
  ...controls: HTMLElement[]
) => makeField(labelOf(`control.${id}`), word(`control.${id}`, 'hint'), ...controls)

/** Whether the row `line` (`makeField`) applies here: one that does not stays laid out, greyed,
 *  its controls disabled and put aside for its dash, so the form keeps its height. The dash says
 *  how the row stands: one already as asked is not written. */
export function fieldApplies(line: HTMLElement, applies: boolean) {
  const items = line.lastElementChild!.children,
    dash = items[items.length - 1] as HTMLElement
  if (dash.hidden === applies) return
  setClass(line, applies ? FIELD : `${FIELD} t3s-faint`)
  dash.hidden = applies
  for (let i = 0; i < items.length - 1; i++) {
    const control = items[i] as HTMLButtonElement
    control.hidden = !applies
    control.disabled = !applies
  }
}

/**
 * What binds the panel's controls to the world read (`watched`): `control`'s `event` writes the
 * world's `part` (`write`), none written while the world lacks it; the world then draws again
 * (`invalidate`), and so does the panel (`changed`).
 */
export const worldWriter =
  <W extends { invalidate?(): void }>(watched: () => W, changed: () => void) =>
  <T>(
    control: HTMLElement,
    event: string,
    part: (world: W) => T | undefined,
    write: (part: T) => void,
  ) =>
    control.addEventListener(event, () => {
      const world = watched(),
        own = part(world)
      if (own === undefined) return
      write(own)
      world.invalidate?.()
      changed()
    })

/** An option of `choice`. */
function makeOption([choice, text, greyed = false, hint = '']: Choice) {
  const option = make('option', '', text)
  option.value = choice
  option.disabled = greyed
  if (hint) option.title = hint
  return option
}

/** Shows `listed` in `select`, `value` chosen: each group under its label, its hint its title; the
 *  options are made again only when the list changed (the list shown again, the same object, is
 *  not compared), the value written only when it differs. */
export function showChoices(select: HTMLSelectElement, listed: readonly Listed[], value: string) {
  const shown = SHOWN.get(select)
  if (shown !== listed && (!shown || !sameList(shown, listed))) {
    SHOWN.set(select, listed)
    select.textContent = ''
    for (const item of listed) {
      if (!('label' in item)) {
        select.append(makeOption(item))
        continue
      }
      const group = make('optgroup')
      group.label = item.label
      if (item.hint) group.title = item.hint
      for (const choice of item.choices) group.append(makeOption(choice))
      select.append(group)
    }
  }
  if (select.value !== value) select.value = value
}

/** A face of an action's button: its icon and its word, its hint its title. */
export interface Face {
  text: string
  title: string
}

/** The face of the action `id`: `icon` and its word (`control.<id>`), its hint its title. */
export const faceOf = ({ word, labelOf }: PanelWords, id: string, icon: string): Face => ({
  text: `${icon} ${labelOf(`control.${id}`)}`,
  title: word(`control.${id}`, 'hint'),
})

/** An action of the controls: a button wearing its `face` (`faceOf`), named by its word whatever
 *  face it wears. */
export function makeAction(words: PanelWords, id: string, face: Face) {
  const button = make('button', 't3s-ctl', face.text)
  button.type = 'button'
  button.title = face.title
  button.setAttribute('aria-label', words.labelOf(`control.${id}`))
  return button
}
