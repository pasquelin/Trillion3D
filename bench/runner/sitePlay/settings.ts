// The page's settings, as a person sets them in the kit's panel (`site/examples/kit/controls.ts` of
// the site): a row a setting, its label and its field — a list, a slider, a toggle, a colour. What
// the play runs inside the page to read and give them (`settingsNow`, `giveSettings`, by
// `page.evaluate`: Playwright sends each function's text, so neither reads a name of this module),
// and what each path plays with: the page's settings as it loaded, a `set` path's own over them
// (`playedWith`), so no path plays with what an earlier one gave.
import type { Globals } from './pageSide.ts'

/** A setting of the page: the label its row wears, and its value as text. */
export interface Setting {
  readonly label: string
  readonly value: string
}

/**
 * Gives each of the page's settings labelled `label` its `value`, as a person sets it in the kit's
 * panel: the row of that label (`[data-rows] > label`, its first span), its field — a list, a
 * slider, a toggle (`true` or `false` alone), a colour — given the value and read back, then told
 * `input` and `change`, so the kit tells the page's `onChange`. A value the field does not hold as
 * asked — a slider's clamped or snapped to its step (read as a number), a colour the browser reads
 * as black, a choice the list does not offer — is refused by name, as a label no row wears: every
 * field given is put back as it was, and none told.
 */
export function giveSettings(settings: readonly Setting[]) {
  type Field = HTMLInputElement | HTMLSelectElement
  const { everywhere } = (globalThis as Globals).__sitePlay!
  const rows = everywhere<HTMLLabelElement>('[data-rows] > label')
  const nameOf = (row: Element) => row.querySelector('span')?.textContent?.trim() ?? ''
  const isInput = (field: Field, type: string): field is HTMLInputElement =>
    field instanceof HTMLInputElement && field.type === type
  const holds = (field: Field, value: string) =>
    isInput(field, 'checkbox')
      ? String(field.checked) === value
      : isInput(field, 'range')
        ? field.valueAsNumber === Number(value)
        : field.value === value
  const given: { field: Field; was: string; on: boolean }[] = []
  const refuse = (why: string) => {
    for (const { field, was, on } of given.reverse())
      if (isInput(field, 'checkbox')) field.checked = on
      else field.value = was
    return why
  }
  for (const { label, value } of settings) {
    const field = rows.find((row) => nameOf(row) === label)?.querySelector<Field>('select, input')
    if (!field)
      return refuse(
        `no setting "${label}" among ${rows.map((row) => `"${nameOf(row)}"`).join(', ')}`,
      )
    const toggle = isInput(field, 'checkbox') ? field : null
    if (toggle && value !== 'true' && value !== 'false')
      return refuse(`"${label}" is a toggle: true or false, not ${value}`)
    given.push({ field, was: field.value, on: toggle?.checked ?? false })
    if (toggle) toggle.checked = value === 'true'
    else field.value = value
    if (!holds(field, value))
      return refuse(`"${label}" holds ${field.value || 'nothing'} where ${value} was asked`)
  }
  for (const { field } of given) {
    field.dispatchEvent(new Event('input'))
    field.dispatchEvent(new Event('change'))
  }
  return null
}

/** The page's settings as they stand: each row of the kit's panel that holds a field, its label and
 *  its value as text, a toggle's `true` or `false`. */
export function settingsNow() {
  const { everywhere } = (globalThis as Globals).__sitePlay!
  const settings: Setting[] = []
  for (const row of everywhere<HTMLLabelElement>('[data-rows] > label')) {
    const field = row.querySelector<HTMLInputElement | HTMLSelectElement>('select, input')
    if (!field) continue
    const label = row.querySelector('span')?.textContent?.trim() ?? ''
    const value =
      field instanceof HTMLInputElement && field.type === 'checkbox'
        ? String(field.checked)
        : field.value
    settings.push({ label, value })
  }
  return settings
}

/** What a path plays with: the page's settings as it loaded (`start`), each at the value `own`
 *  gives its label; a label `start` lacks kept last, for the page to refuse by name. */
export function playedWith(start: readonly Setting[], own: readonly Setting[]): Setting[] {
  const asked = new Map(own.map(({ label, value }) => [label, value] as const))
  const known = new Set(start.map(({ label }) => label))
  return start
    .map(({ label, value }) => ({ label, value: asked.get(label) ?? value }))
    .concat(own.filter(({ label }) => !known.has(label)))
}

/** The settings of `wanted` whose value the page, its settings `now`, does not hold: those to give. */
export const settingsToGive = (now: readonly Setting[], wanted: readonly Setting[]) =>
  wanted.filter(
    ({ label, value }) => !now.some((one) => one.label === label && one.value === value),
  )
