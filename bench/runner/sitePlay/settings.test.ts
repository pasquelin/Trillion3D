// The page's settings given as a person gives them (`settings.ts`), on fields that hold a value as a
// browser's do (the HTML standard's value sanitization: a slider's clamped to its range and rounded
// to its step, a colour not `#rrggbb` read as black, a list's one of its options or none): a value
// held as asked is given and told; one the field holds otherwise, a toggle given neither `true` nor
// `false`, a label no row wears, is refused by name, every field put back, none told.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { giveSettings } from './settings.ts'

/** A slider's range and step. */
type Range = { min: number; max: number; step: number }

/** A field's value as a browser holds it once given `text`: a slider's a number within its range on
 *  its step (its middle for no number), a colour's `#rrggbb` in small letters (black for another),
 *  any other's the text. */
function sanitised(type: string, text: string, { min, max, step }: Range) {
  if (type === 'color') return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : '#000000'
  if (type !== 'range') return text
  const asked = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) ? Number(text) : min + (max - min) / 2
  const stepped = min + Math.round((Math.min(Math.max(asked, min), max) - min) / step) * step
  return String(stepped > max ? stepped - step : stepped)
}

/** An input as a browser's: its value held as `sanitised` says, the events it was told. */
class FakeInput extends EventTarget {
  told: string[] = []
  checked = false
  readonly type: string
  readonly range: Range
  #value = ''
  constructor(type: string, value: string, range: Range = { min: 0, max: 100, step: 1 }) {
    super()
    this.type = type
    this.range = range
    this.value = value
  }
  get value() {
    return this.#value
  }
  set value(text: string) {
    this.#value = sanitised(this.type, text, this.range)
  }
  get valueAsNumber() {
    return this.type === 'range' ? Number(this.#value) : NaN
  }
  override dispatchEvent(event: Event) {
    this.told.push(event.type)
    return true
  }
}

/** A list as a browser's: its value one of its options, none for another. */
class FakeSelect extends EventTarget {
  told: string[] = []
  readonly options: { value: string }[]
  #value = ''
  constructor(options: { value: string }[], value: string) {
    super()
    this.options = options
    this.value = value
  }
  get value() {
    return this.#value
  }
  set value(text: string) {
    this.#value = this.options.some((option) => option.value === text) ? text : ''
  }
  override dispatchEvent(event: Event) {
    this.told.push(event.type)
    return true
  }
}

type Field = FakeInput | FakeSelect

/** The kit's panel of `fields` by label, as the page side finds it: its fields' classes the
 *  browser's, its rows each its label and its field; taken off when the test ends. */
function panel(t: TestContext, fields: Record<string, Field>) {
  const rows = Object.entries(fields).map(([label, field]) => ({
    querySelector: (selector: string) => (selector === 'span' ? { textContent: label } : field),
  }))
  const globals = globalThis as Record<string, unknown>
  const page = { HTMLInputElement: FakeInput, HTMLSelectElement: FakeSelect }
  Object.assign(globals, page, { __sitePlay: { everywhere: () => rows } })
  t.after(() => {
    for (const name of [...Object.keys(page), '__sitePlay']) delete globals[name]
  })
  return fields
}

/** The cadence chart's settings: its two loads, the pause, a colour and the motion. */
const chartPanel = (t: TestContext) =>
  panel(t, {
    'Gpu load': new FakeInput('range', '0', { min: 0, max: 256, step: 2 }),
    'Cpu load': new FakeInput('range', '0', { min: 0, max: 40, step: 0.5 }),
    Pause: new FakeInput('checkbox', 'on'),
    Colour: new FakeInput('color', '#3c8ce0'),
    Motion: new FakeSelect([{ value: 'cross' }, { value: 'strafe' }], 'cross'),
  })

const give = (settings: Record<string, string>) =>
  giveSettings(Object.entries(settings).map(([label, value]) => ({ label, value })))

test('a value each field holds as asked is given, then told input and change', (t) => {
  const fields = chartPanel(t)
  const asked = {
    'Gpu load': '64',
    'Cpu load': '8.0',
    Pause: 'true',
    Colour: '#ff8a1e',
    Motion: 'strafe',
  }
  assert.equal(give(asked), null)
  const values = Object.values(fields).map((field) => field.value)
  assert.deepEqual(values, ['64', '8', 'on', '#ff8a1e', 'strafe'], 'a slider read as a number')
  assert.equal((fields.Pause as FakeInput).checked, true)
  for (const field of Object.values(fields)) assert.deepEqual(field.told, ['input', 'change'])
})

// Mutant: the value left unread back, red on the clamped slider.
test('a value a field holds otherwise is refused by name, every field put back, none told', (t) => {
  const fields = chartPanel(t)
  const refusals = [
    [{ 'Gpu load': '300' }, /"Gpu load" holds 256 where 300 was asked/],
    [{ 'Gpu load': '7' }, /"Gpu load" holds 8 where 7 was asked/],
    [{ 'Cpu load': '8.3' }, /"Cpu load" holds 8\.5 where 8\.3 was asked/],
    [{ Colour: 'red' }, /"Colour" holds #000000 where red was asked/],
    [{ Motion: 'orbit' }, /"Motion" holds nothing where orbit was asked/],
    [{ Pause: 'yes' }, /"Pause" is a toggle: true or false, not yes/],
    [{ Speed: 'fast' }, /no setting "Speed" among "Gpu load", "Cpu load", "Pause"/],
  ] as const
  for (const [asked, why] of refusals) {
    // Each asked after settings a field holds: those are put back too.
    const refused = give({ 'Cpu load': '20', Pause: 'true', ...asked })
    assert.match(refused ?? '', why)
    const values = Object.values(fields).map((field) => field.value)
    assert.deepEqual(values, ['0', '0', 'on', '#3c8ce0', 'cross'], `${why}: every field put back`)
    assert.equal((fields.Pause as FakeInput).checked, false, `${why}: the toggle put back`)
    for (const field of Object.values(fields)) assert.deepEqual(field.told, [], `${why}: none told`)
  }
})
