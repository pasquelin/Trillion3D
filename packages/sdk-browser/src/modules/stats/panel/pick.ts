import { make, setClass } from './dom.ts'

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

/** A row of the panel's controls, as a summary line reads: `label` left, its `controls` right as
 *  its value, `hint` its title; last in its value a dash (`t3s-none`), shown in the controls' place
 *  while the row does not apply here (`fieldApplies`). */
export function makeField(label: string, hint: string, ...controls: HTMLElement[]) {
  const line = make('div', 't3s-line t3s-field')
  line.title = hint
  const value = make('span')
  const dash = make('span', 't3s-none', '—')
  dash.hidden = true
  value.append(...controls, dash)
  line.append(make('span', '', label), value)
  return line
}

/** Whether the row `line` (`makeField`) applies here: one that does not stays laid out, greyed,
 *  its controls disabled and put aside for its dash, so the form keeps its height. */
export function fieldApplies(line: HTMLElement, applies: boolean) {
  setClass(line, applies ? 't3s-line t3s-field' : 't3s-line t3s-field t3s-faint')
  const items = Array.from(line.children[1].children) as HTMLElement[]
  const dash = items.pop()!
  dash.hidden = applies
  for (const control of items as (HTMLButtonElement | HTMLSelectElement)[]) {
    control.hidden = !applies
    control.disabled = !applies
  }
}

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
      group.append(...item.choices.map(makeOption))
      select.append(group)
    }
  }
  if (select.value !== value) select.value = value
}
