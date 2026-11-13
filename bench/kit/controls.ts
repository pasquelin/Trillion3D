/**
 * The page's settings panel, headless: what a site page declares with `controls` — sliders,
 * colours, toggles, choices, buttons, lines of help — read at their declared start, nothing drawn.
 * Every panel a page declares is kept on the page's global (`benchControls`), so that a scenario
 * presses a control by its name at one of its frames (`pressControl`) as a person presses it in the
 * site's panel: a button runs the page's own function, a setting takes its new value and the page's
 * `onChange` is told its key. The page's code runs, under the bench's clock: no copy of it here.
 */

/** A setting as a page declares it, its kind read from the value: `[min, max, value]` or
 *  `[min, max, value, step]` a slider, `'#rrggbb'` a colour, any other text a line of help,
 *  `true`/`false` a toggle, `['a', 'b', …]` a choice starting on its first option, a function a
 *  button. */
export type ControlSpec =
  | readonly [number, number, number]
  | readonly [number, number, number, number]
  | string
  | boolean
  | readonly string[]
  | (() => void)

/** The value a declared setting starts at: a button has none, a line of help none. */
type ControlValue<Spec> = Spec extends readonly number[]
  ? number
  : Spec extends readonly string[]
    ? string
    : Spec extends boolean
      ? boolean
      : Spec extends `#${string}`
        ? string
        : never

export type ControlValues<Specs> = {
  -readonly [
    Key in keyof Specs as [ControlValue<Specs[Key]>] extends [never] ? never : Key
  ]: ControlValue<Specs[Key]>
}

/** What a setting holds. */
export type Value = number | string | boolean

/** A panel as its page declared it: the specs, the live values, the page's listener. */
interface Panel {
  specs: Readonly<Record<string, ControlSpec>>
  values: Record<string, Value>
  onChange: ((values: Record<string, Value>, key?: string) => void) | null
}

/** The panels this process's pages declared, on the global: the page's kit and the bench's may be
 *  two instances of this module (a page read from the `--engine` checkout). */
const panels = () => ((globalThis as { benchControls?: Panel[] }).benchControls ??= [])

/** The value `spec` starts at, `undefined` for a button or a line of help. */
function startValue(spec: ControlSpec): Value | undefined {
  if (typeof spec === 'function') return undefined
  if (typeof spec === 'boolean') return spec
  if (typeof spec === 'string') return spec.startsWith('#') ? spec.toLowerCase() : undefined
  return typeof spec[0] === 'number' ? (spec[2] as number) : spec[0]
}

/**
 * The page's settings at their declared start: `onChange(values)` runs once, with no key, as a
 * page's panel runs it at start, and the values are returned — the object a press then writes
 * (`pressControl`). A world handed in its place is ignored: the bench draws no counters over the
 * scene.
 */
export function controls<const Specs extends Record<string, ControlSpec>>(
  specs: Specs,
  onChange?: ((values: ControlValues<Specs>, key?: keyof ControlValues<Specs>) => void) | object,
): ControlValues<Specs> {
  const values: Record<string, Value> = {}
  for (const [key, spec] of Object.entries(specs)) {
    const value = startValue(spec)
    if (value !== undefined) values[key] = value
  }
  const live = values as ControlValues<Specs>
  const listener = typeof onChange === 'function' ? onChange : null
  panels().push({ specs, values, onChange: listener as Panel['onChange'] })
  listener?.(live)
  return live
}

/** Why `value` is not one the setting `key` declared as `spec` takes, `null` where it is one: a
 *  toggle takes `true` or `false`, a colour `'#rrggbb'`, a slider a number between its bounds, a
 *  choice one of its options, a line of help nothing. */
function refusedValue(key: string, spec: Exclude<ControlSpec, () => void>, value: Value) {
  if (typeof spec === 'boolean')
    return typeof value === 'boolean' ? null : `${key} is a toggle: true or false`
  if (typeof spec === 'string')
    return !spec.startsWith('#')
      ? `${key} is a line of help: it takes no value`
      : typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
        ? null
        : `${key} is a colour: '#rrggbb'`
  if (typeof spec[0] === 'number') {
    const [min, max] = spec as readonly number[]
    return typeof value === 'number' && value >= min && value <= max
      ? null
      : `${key} is a slider from ${min} to ${max}`
  }
  return (spec as readonly string[]).includes(value as string)
    ? null
    : `${key} is a choice of ${spec.join(', ')}`
}

/** Every control the pages declared, by name. */
const declaredControls = () => panels().flatMap((panel) => Object.keys(panel.specs))

/**
 * Presses the control `name` of the page's panels — the last panel declaring it — as a person
 * presses it in the site's panel: a button runs its function; a setting takes `value` and its
 * panel's `onChange` is told the values and its key, as the site's panel tells it after a change.
 * Refused by name: a control no panel declares, a value given to a button, a setting given none
 * or one it does not take (`refusedValue`).
 */
export function pressControl(name: string, value?: Value) {
  const panel = panels().findLast((each) => Object.hasOwn(each.specs, name))
  if (!panel)
    throw new Error(
      `BENCH_CONTROL: the page declares no control ${name}; it declares ${declaredControls().join(', ') || 'none'}`,
    )
  const spec = panel.specs[name]
  if (typeof spec === 'function') {
    if (value !== undefined)
      throw new Error(`BENCH_CONTROL: ${name} is a button: it takes no value`)
    spec()
    return
  }
  const refused =
    value === undefined
      ? `${name} is a setting: it is given a value`
      : refusedValue(name, spec, value)
  if (refused) throw new Error(`BENCH_CONTROL: ${refused}`)
  // A colour is held as the site's panel holds it: lower case.
  panel.values[name] =
    typeof value === 'string' && typeof spec === 'string' ? value.toLowerCase() : value!
  panel.onChange?.(panel.values, name)
}
