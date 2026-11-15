// What the play runs inside the page (`page.evaluate`). Playwright sends each function's text, so
// none reads a name of this module: each reads the page's `window.__workbench` — the stats panel's
// instruments, which the site's kit publishes on `?workbench` (`site/examples/kit/stats.ts`) — the
// panel's own controls in the document, and the play's state it keeps in `window.__sitePlay`.

/** A time window of the panel (`StatsKeptWindows.time`), as far as the page side reads it. */
interface TimeWindowLike {
  images: { atMs: number }[]
}

/** A why window of the panel (`StatsKeptWindows.why`), as far as the page side reads it. */
interface WhyWindowLike {
  images: { atMs: number; role: string; causes: string[] }[]
}

/** The instruments the site's kit publishes, as far as the play uses them. */
interface Workbench {
  read(): { time: TimeWindowLike | null; why: WhyWindowLike | null } | null
  readonly report: {
    schema?: string
    fault: string | null
    world: { waiting: boolean }
    readers: Record<string, string>
    time: unknown[]
    /** What the world draws at (schema `trillion3d-stats/3`); none in an older engine's report. */
    quality?: unknown
  } | null
  series(options: {
    everyMs: number
    forMs: number
    definition: number | 'native'
  }): Promise<{ zip: Blob; index: { count: number; cut: unknown } }>
}

/** What the play keeps in the page: the time windows landed since the path began, the world's
 *  start on the page's clock as the windows bound it (`startMs`), the path's start and end
 *  (`performance.now()`), and the pictures under way. */
interface PlayState {
  windows: TimeWindowLike[]
  last: TimeWindowLike | null
  startMs: number
  t0: number
  t1: number
  pictures: Promise<{ count: number; cut: unknown }> | null
  /** Every element the selector finds in the document and under every open shadow root of the page,
   *  the document's first: the panel and the page's controls live under such roots. */
  everywhere<T extends Element>(selector: string): T[]
}

type Globals = { __workbench?: Workbench; __sitePlay?: PlayState }

/** Pictures asked of a path: the panel's series, saved to the play's server as `name`. */
interface PageSeries {
  everyMs: number
  forMs: number
  definition: number | 'native'
  name: string
}

/** Why the panel is not ready yet, `null` once it is: mounted, no fault, its world drawn, its time
 *  reader reading, a time window read, no reader failed or missing — the panel's own `ok`. */
export function panelNotReady(): string | null {
  const bench = (globalThis as Globals).__workbench
  if (!bench) return 'no window.__workbench: the page was not opened with ?workbench'
  const report = bench.report
  if (!report) return 'no stats panel mounted yet'
  if (report.fault) return `the panel's fault: ${report.fault}`
  if (report.world.waiting) return 'its world drew no frame yet'
  const readers = Object.entries(report.readers)
  const wrong = readers.filter(([, state]) => state === 'failed' || state === 'missing')
  if (wrong.length) return `readers ${wrong.map((pair) => pair.join(' ')).join(', ')}`
  if (report.readers.time !== 'reading') return `the time reader is ${report.readers.time}`
  return report.time.length ? null : 'no time window read yet'
}

/**
 * Keeps every time window the panel reads (`__workbench.read().time`, once a second), polled every
 * `pollMs`; each bounds the world's start on the page's clock from above: a window's last image
 * (`atMs`, ms since the world started, at its frame) was drawn before the poll that saw it, so
 * `now − atMs` is never below the start, and the least of them is within a frame or two of it.
 */
export function keepWindows(pollMs: number) {
  const page = globalThis as Globals
  const state: PlayState = {
    windows: [],
    last: null,
    startMs: Number.POSITIVE_INFINITY,
    t0: 0,
    t1: 0,
    pictures: null,
    everywhere<T extends Element>(selector: string) {
      const found: T[] = []
      const read = (root: Document | ShadowRoot) => {
        for (const one of root.querySelectorAll<T>(selector)) found.push(one)
        for (const host of root.querySelectorAll('*')) if (host.shadowRoot) read(host.shadowRoot)
      }
      read(document)
      return found
    },
  }
  page.__sitePlay = state
  setInterval(() => {
    const time = page.__workbench?.read()?.time ?? null
    if (!time || time === state.last) return
    state.last = time
    state.windows.push(time)
    const image = time.images.at(-1)
    if (image) state.startMs = Math.min(state.startMs, performance.now() - image.atMs)
  }, pollMs)
}

/** Closes the panel's Details window by its own close button, as a viewer does; says whether one
 *  was open. */
export function closeDetails() {
  const closes: HTMLElement[] = []
  const read = (root: Document | ShadowRoot) => {
    for (const one of root.querySelectorAll<HTMLElement>('button.t3x-close')) closes.push(one)
    for (const host of root.querySelectorAll('*')) if (host.shadowRoot) read(host.shadowRoot)
  }
  read(document)
  for (const close of closes) close.click()
  return closes.length > 0
}

/**
 * Gives each of the page's settings labelled `label` its `value`, as a person sets it in the kit's
 * panel: the row of that label (`[data-rows] > label`, its first span), its field — a list, a
 * slider, a toggle (`true`/`false`), a colour — given the value, then told `input` and `change`, so
 * the kit tells the page's `onChange`. Says what is missing instead — a label no row wears, a value
 * a list does not offer —, nothing given.
 */
export function giveSettings(settings: { label: string; value: string }[]) {
  const { everywhere } = (globalThis as Globals).__sitePlay!
  const rows = everywhere<HTMLLabelElement>('[data-rows] > label')
  const nameOf = (row: Element) => row.querySelector('span')?.textContent?.trim() ?? ''
  const fields: { value: string; field: HTMLInputElement | HTMLSelectElement }[] = []
  for (const { label, value } of settings) {
    const row = rows.find((one) => nameOf(one) === label)
    const field = row?.querySelector<HTMLInputElement | HTMLSelectElement>('select, input')
    if (!field)
      return `no setting "${label}" among ${rows.map((one) => `"${nameOf(one)}"`).join(', ')}`
    if (field instanceof HTMLSelectElement && ![...field.options].some((o) => o.value === value))
      return `"${label}" offers no ${value}`
    fields.push({ value, field })
  }
  for (const { value, field } of fields) {
    if (field instanceof HTMLInputElement && field.type === 'checkbox')
      field.checked = value === 'true'
    else field.value = value
    field.dispatchEvent(new Event('input'))
    field.dispatchEvent(new Event('change'))
  }
  return null
}

/**
 * Begins a path: the panel's windows cleared by its own reset (the button marked ↺), the windows
 * kept forgotten, the start marked, the series of pictures started when asked, then the page's
 * control labelled `label` pressed (`null`: none). Says what is missing instead, nothing done.
 */
export function beginPath({ label, series }: { label: string | null; series: PageSeries | null }) {
  const page = globalThis as Globals
  const state = page.__sitePlay!
  const { everywhere } = state
  const buttons = (selector: string) => everywhere<HTMLElement>(selector)
  const reset = buttons('button.t3s-ctl').find((b) => b.textContent?.trim().startsWith('↺'))
  if (!reset) return 'the stats panel shows no reset button'
  const controls = buttons('[data-rows] > button')
  const control = label === null ? null : controls.find((b) => b.textContent?.trim() === label)
  if (control === undefined)
    return `no control "${label}" among ${controls.map((b) => `"${b.textContent}"`).join(', ')}`
  reset.click()
  state.windows = []
  state.t0 = performance.now()
  if (series) {
    const { name, ...options } = series
    state.pictures = page.__workbench!.series(options).then(async ({ zip, index }) => {
      const answer = await fetch(`/upload/${name}`, { method: 'PUT', body: zip })
      if (!answer.ok) throw new Error(`SITE_PLAY_UPLOAD: the server answered ${answer.status}`)
      return { count: index.count, cut: index.cut }
    })
    // Read once the path ends (`picturesTaken`): a failure meanwhile is no page error.
    state.pictures.catch(() => {})
  }
  control?.click()
  return null
}

/** Ends the path: its end marked on the page's clock — now, or just past the image the world drew
 *  at `atMs` (its clock: the last image of a moved view). */
export function endPath(atMs: number | null) {
  const state = (globalThis as Globals).__sitePlay!
  state.t1 = atMs === null ? performance.now() : state.startMs + atMs + 1
}

/** Whether the main view moved in the panel's last why window (`viewMoved`, stamped on each image
 *  of a view whose pose changed): the time of its last moved image (`atMs`), `-1` for a window of
 *  still images; `null` while no window of the main view was read since the path began. */
export function lastMoved() {
  const why = (globalThis as Globals).__workbench?.read()?.why
  const main = why?.images.filter((image) => image.role === 'main') ?? []
  if (!main.length) return null
  const moved = main.filter((image) => image.causes.includes('viewMoved'))
  return moved.length ? moved[moved.length - 1].atMs : -1
}

/** Whether a window holding the path's end has landed: its last image drawn past the end by more
 *  than the world's start is bounded within (50 ms, a few frames). */
export function pathLanded() {
  const state = (globalThis as Globals).__sitePlay!
  const image = state.windows.at(-1)?.images.at(-1)
  return image !== undefined && state.startMs + image.atMs >= state.t1 + 50
}

/** What the path read: its windows, the world's start, the path's start and end. */
export function pathRead() {
  const { windows, startMs, t0, t1 } = (globalThis as Globals).__sitePlay!
  return { windows, startMs, t0, t1 }
}

/** The panel's report, as its JSON button saves it. */
export const reportText = () => JSON.stringify((globalThis as Globals).__workbench!.report, null, 2)

/** What the panel's report says the world draws at as it stands: its schema and its `quality`
 *  (`null` where it says none: an engine whose report holds no quality). */
export function qualityNow() {
  const report = (globalThis as Globals).__workbench?.report
  return { schema: report?.schema ?? null, quality: report?.quality ?? null }
}

/** The series of the path, once its pictures are taken and sent: their count, where it was cut;
 *  `null` with none asked. */
export async function picturesTaken() {
  return (globalThis as Globals).__sitePlay!.pictures
}

/**
 * The panel's view list (the select offering `beauty`), read again as a viewer opening it does (its
 * focus): its views, each its name, its label and whether the engine draws it here, and the one it
 * shows; with `mode` one it offers and draws, that view chosen first, as a viewer chooses it.
 * `null` without a list.
 */
export function panelViews(mode: string | null) {
  const { everywhere } = (globalThis as Globals).__sitePlay!
  const lists = everywhere<HTMLSelectElement>('select.t3s-sel')
  const list = lists.find((select) => [...select.options].some((o) => o.value === 'beauty'))
  if (!list) return null
  list.focus()
  list.blur()
  const views = [...list.options].map(({ value, disabled, textContent }) => ({
    value,
    disabled,
    label: textContent,
  }))
  const asked = views.find((view) => view.value === mode)
  if (asked && !asked.disabled) {
    list.value = asked.value
    list.dispatchEvent(new Event('change'))
  }
  return { views, shown: list.value }
}

/** The page's view — the largest canvas, its box in CSS pixels — and the height nearest its middle
 *  where a press `inset` pixels left of its right edge lands on it, not on a panel over it
 *  (`pressY`, `null` where none does); `null` without a canvas. */
export function viewBox(inset: number) {
  const area = (c: HTMLCanvasElement) => c.clientWidth * c.clientHeight
  const view = [...document.querySelectorAll('canvas')].sort((a, b) => area(b) - area(a))[0]
  if (!view) return null
  const { x, y, width, height } = view.getBoundingClientRect()
  const right = x + width - inset
  let pressY: number | null = null
  for (let step = 0; step < height / 2 && pressY === null; step += 16)
    for (const at of [y + height / 2 - step, y + height / 2 + step])
      if (pressY === null && document.elementFromPoint(right, at) === view) pressY = at
  return { x, y, width, height, pressY }
}

/** While `refuse`, the page's asks for a pointer lock are refused, as a browser may: a person's
 *  head then turns by its drag (`camera/controls/look.ts`), so a turn of several strokes goes one
 *  way; then the lock is the page's again, none left held. */
export function refusePointerLock(refuse: boolean) {
  const page = globalThis as { __sitePlayLock?: Element['requestPointerLock'] }
  const proto = Element.prototype
  if (refuse && !page.__sitePlayLock) {
    page.__sitePlayLock = proto.requestPointerLock
    proto.requestPointerLock = () =>
      Promise.reject(new DOMException('the play turns the view by a drag', 'NotAllowedError'))
  } else if (!refuse && page.__sitePlayLock) {
    proto.requestPointerLock = page.__sitePlayLock
    delete page.__sitePlayLock
  }
  document.exitPointerLock?.()
}
