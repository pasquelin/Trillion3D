// THE FRAME CENSUS: what a device did, read off the kit's records (`tests/kit/fakeDevice/`) as facts a
// golden holds — the commands and the passes in order, the programs and layouts made as hashes of their
// text, the resource at each binding, the queue's writes, the resources still alive, the metrics —, and
// the comparison that names each fact that moved. What pins a frame before a pass moves into a module,
// and proves after the move that nothing of the frame did (`census.test.ts`).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { families } from '../../session/host/families.ts'

/** What the census reads of a device: the arrays the kit's device records (`fakeDevice`), as the
 *  facts are read off them; a hand-made one for the census's own proof. */
export interface CensusDevice {
  readonly commands: readonly string[]
  readonly passDescriptors: readonly ({ label?: string } | undefined)[]
  readonly dispatches: readonly { pass: number; entryPoint: string }[]
  readonly draws: readonly { pass: number; pipeline: { label?: string } }[]
  readonly writes: readonly { buffer: unknown; offset: number; data: ArrayBufferView }[]
  readonly textureWrites: readonly { destination: { texture: unknown }; data: ArrayBufferView }[]
  readonly renderPipelines: readonly object[]
  readonly computePipelines: readonly object[]
  readonly bindGroupLayouts: readonly object[]
  readonly pipelineLayouts: readonly object[]
  readonly bindGroups: readonly {
    label?: string
    entries: Iterable<{ binding: number; resource: unknown }>
  }[]
  readonly textures: readonly CensusTexture[]
  readonly buffers: readonly { label?: string; size: number }[]
  readonly destroyed: readonly object[]
}

/** A texture as the census reads it: the kit's (`FakeTexture`), its size read out. */
interface CensusTexture {
  label?: string
  format: string
  width: number
  height: number
  depthOrArrayLayers: number
  mipLevelCount: number
}

/** Where a window of the device's records starts: the length of each record a frame appends to. */
type CensusMarks = {
  [K in 'commands' | 'dispatches' | 'draws' | 'writes' | 'textureWrites']: number
}

/** The marks of a device that recorded nothing yet. */
export const NO_MARKS: CensusMarks = {
  commands: 0,
  dispatches: 0,
  draws: 0,
  writes: 0,
  textureWrites: 0,
}

/** Where the device's records stand now: the next window starts there. */
export const marksOf = (device: CensusDevice): CensusMarks => ({
  commands: device.commands.length,
  dispatches: device.dispatches.length,
  draws: device.draws.length,
  writes: device.writes.length,
  textureWrites: device.textureWrites.length,
})

/** What a window of the device did, in call order, each run of one fact folded (`runs`): the
 *  commands that open a GPU encoder of their own (`compute <label>`, `render <label>`, clears, copies),
 *  the dispatches by pass and entry point, the draws by pass and program, the queue's buffer writes
 *  (the buffer, the offset, the bytes and a hash of them) and its texture writes. */
export interface WindowFacts {
  commands: string[]
  dispatches: string[]
  draws: string[]
  writes: string[]
  textureWrites: string[]
}

/** What the whole device made, each as a multiset — sorted, a fact made twice listed twice —: the
 *  pipelines (label, entry points, a hash of each stage's text, of the layout and of the rest of the
 *  state), the bind group and pipeline layouts (label and a hash), the bind groups (label and the
 *  resource at each binding). */
export interface DeviceFacts {
  pipelines: string[]
  bindGroupLayouts: string[]
  pipelineLayouts: string[]
  bindGroups: string[]
}

/** The session tag a session's handle joins to a label (`gpu/core/sessionHandle.ts`). */
const SESSION_TAG = / ?@t3d:\d+/g

/** A label as the engine wrote it, its session tag left out. */
const plainLabel = (label: string) => label.replace(SESSION_TAG, '')

/** Whether `value` is an object, a function's left out. */
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The label `value` carries, its session tag left out; `unlabelled` for none. */
function labelOf(value: unknown) {
  const label = isObject(value) ? value.label : undefined
  return typeof label === 'string' && label ? plainLabel(label) : 'unlabelled'
}

/** The bytes `view` holds, where they sit. */
const bytesOf = (view: ArrayBufferView) =>
  new Uint8Array(view.buffer, view.byteOffset, view.byteLength)

/** A short hash of a text or of bytes: twelve characters of its SHA-256. */
const hashOf = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('base64url').slice(0, 12)

/**
 * `value` as data a golden holds, its keys sorted: a shader module as the hash of its code, a texture,
 * a view of one and a buffer of the kit by their label, bytes by their hash, a function and a key
 * `drop` names left out. An object met again on its own path is a cycle, named so.
 */
export function stableOf(value: unknown, drop?: RegExp, path = new Set<object>()): unknown {
  if (typeof value === 'function') return undefined
  if (typeof value === 'bigint') return String(value)
  if (!isObject(value)) return value
  if (ArrayBuffer.isView(value)) return `bytes ${hashOf(bytesOf(value))}`
  if (value instanceof ArrayBuffer) return `bytes ${hashOf(new Uint8Array(value))}`
  if (typeof value.code === 'string' && typeof value.getCompilationInfo === 'function')
    return `module ${labelOf(value)} ${hashOf(value.code)}`
  if (Array.isArray(value.views) && typeof value.createView === 'function')
    return `texture ${labelOf(value)}`
  if (value.data instanceof Uint8Array && typeof value.usage === 'number')
    return `buffer ${labelOf(value)}`
  if (path.has(value)) return 'cycle'
  path.add(value)
  try {
    if (value instanceof Map) return stableOf([...value], drop, path)
    if (value instanceof Set) return stableOf([...value], drop, path)
    if (Array.isArray(value)) return value.map((item) => stableOf(item, drop, path) ?? null)
    const out: Record<string, unknown> = {}
    // A view of the kit holds its texture apart (`fakeResources.ts`): named by it.
    const viewed = Reflect.get(value, 'texture')
    if (isObject(viewed) && !Object.keys(value).includes('texture'))
      out.texture = `texture ${labelOf(viewed)}`
    for (const key of Object.keys(value).sort()) {
      if (drop?.test(key)) continue
      const item = stableOf(value[key], drop, path)
      if (item !== undefined) out[key] = item
    }
    return out
  } finally {
    path.delete(value)
  }
}

/** The hash of `value` as data (`stableOf`). */
const hashOfData = (value: unknown) => hashOf(JSON.stringify(stableOf(value)) ?? 'undefined')

/** `items` with each run of one item folded into one entry, its count after it (`label ×3`). */
export function runs(items: readonly string[]) {
  const out: string[] = []
  for (let at = 0; at < items.length; ) {
    let end = at + 1
    while (end < items.length && items[end] === items[at]) end++
    out.push(end - at > 1 ? `${items[at]} ×${end - at}` : items[at])
    at = end
  }
  return out
}

/** The facts of the window of `device` from `from` on (`WindowFacts`). */
export function windowFacts(device: CensusDevice, from: CensusMarks): WindowFacts {
  const passLabel = (pass: number) => labelOf(device.passDescriptors[pass])
  return {
    commands: runs(device.commands.slice(from.commands).map(plainLabel)),
    dispatches: runs(
      device.dispatches
        .slice(from.dispatches)
        .map(({ pass, entryPoint }) => `${passLabel(pass)}: ${entryPoint}`),
    ),
    draws: runs(
      device.draws
        .slice(from.draws)
        .map(({ pass, pipeline }) => `${passLabel(pass)} ← ${labelOf(pipeline)}`),
    ),
    writes: runs(
      device.writes.slice(from.writes).map(({ buffer, offset, data }) => {
        const bytes = bytesOf(data)
        return `${labelOf(buffer)} @${offset} ${bytes.byteLength} B ${hashOf(bytes)}`
      }),
    ),
    textureWrites: runs(
      device.textureWrites.slice(from.textureWrites).map(({ destination, data }) => {
        const bytes = bytesOf(data)
        return `${labelOf(destination.texture)} ${bytes.byteLength} B ${hashOf(bytes)}`
      }),
    ),
  }
}

/** The code of the shader module of a stage, as the kit's device keeps it: the hash of its text. */
function stageOf(stage: unknown) {
  if (!isObject(stage)) return '-'
  const code = isObject(stage.module) ? stage.module.code : undefined
  return `${String(stage.entryPoint ?? '-')} ${typeof code === 'string' ? hashOf(code) : 'no code'}`
}

/** A layout as its hash: `auto`, or the hash of the pipeline layout's groups. */
const layoutOf = (layout: unknown) => (layout === 'auto' ? 'auto' : hashOfData(layout))

/** `stage` without its module, which `stageOf` reads apart. */
const withoutModule = (stage: unknown) => (isObject(stage) ? { ...stage, module: undefined } : stage)

/** One render pipeline as a fact: its label, each stage's entry point and code, its layout and the
 *  rest of its state (targets, blend, primitive, depth), each as a hash. */
function renderPipelineFact(descriptor: object) {
  const { layout, vertex, fragment, ...state } = descriptor as Record<string, unknown>
  const rest = {
    ...state,
    label: undefined,
    vertex: withoutModule(vertex),
    fragment: withoutModule(fragment),
  }
  return `render ${labelOf(descriptor)} | vs ${stageOf(vertex)} | fs ${stageOf(fragment)} | layout ${layoutOf(layout)} | state ${hashOfData(rest)}`
}

/** One compute pipeline as a fact: its label, its entry point and code, its layout and constants. */
function computePipelineFact(descriptor: object) {
  const { layout, compute } = descriptor as Record<string, unknown>
  return `compute ${labelOf(descriptor)} | cs ${stageOf(compute)} | layout ${layoutOf(layout)} | state ${hashOfData(withoutModule(compute))}`
}

/** What a binding binds, named: the buffer of a buffer binding, the texture a view is of, else the
 *  resource's own label. */
function resourceOf(resource: unknown) {
  if (!isObject(resource)) return String(resource)
  if ('buffer' in resource) return `buffer ${labelOf(resource.buffer)}`
  const viewed = Reflect.get(resource, 'texture')
  if (isObject(viewed)) return `view of ${labelOf(viewed)}`
  return labelOf(resource)
}

/** One bind group as a fact: its label and the resource at each binding, by binding. */
function bindGroupFact(group: CensusDevice['bindGroups'][number]) {
  const entries = [...group.entries]
    .sort((a, b) => a.binding - b.binding)
    .map(({ binding, resource }) => `${binding}=${resourceOf(resource)}`)
  return `${labelOf(group)} | ${entries.join(' ')}`
}

/** `items` sorted: a multiset, read whatever order the device made them in. */
const sorted = (items: readonly string[]) => [...items].sort()

/** The facts of everything `device` made (`DeviceFacts`). */
export function deviceFacts(device: CensusDevice): DeviceFacts {
  return {
    pipelines: sorted([
      ...device.renderPipelines.map(renderPipelineFact),
      ...device.computePipelines.map(computePipelineFact),
    ]),
    bindGroupLayouts: sorted(
      device.bindGroupLayouts.map(
        (layout) => `${labelOf(layout)} ${hashOfData(Reflect.get(layout, 'entries'))}`,
      ),
    ),
    pipelineLayouts: sorted(
      device.pipelineLayouts.map(
        (layout) => `${labelOf(layout)} ${hashOfData(Reflect.get(layout, 'bindGroupLayouts'))}`,
      ),
    ),
    bindGroups: sorted(device.bindGroups.map(bindGroupFact)),
  }
}

/** The textures and buffers `device` made and destroyed none of, by label, size and format: a
 *  multiset, the order resources go in left out. */
export function liveOf(device: CensusDevice) {
  const gone = new Set<object>(device.destroyed)
  return sorted([
    ...device.textures
      .filter((texture) => !gone.has(texture))
      .map(
        (t) =>
          `texture ${labelOf(t)} ${t.width}×${t.height}×${t.depthOrArrayLayers} ${t.format} ${t.mipLevelCount} mips`,
      ),
    ...device.buffers
      .filter((buffer) => !gone.has(buffer))
      .map((buffer) => `buffer ${labelOf(buffer)} ${buffer.size} B`),
  ])
}

/** A time a metric holds, in milliseconds: none is pinned, a clock's reading never being the frame's. */
const TIME_KEY = /Ms$/

/** The metrics as the census pins them: every measure but the times (`TIME_KEY`), at any depth. */
export const metricFacts = (metrics: object) => stableOf(metrics, TIME_KEY)

/** The engine's CPU clock (`performance.now`) held at `at` until the returned call puts it back: a
 *  frame whose words hold a time (the graphs' clocks, the exposure's adaptation, the stamps) writes
 *  the same bytes at every run. */
export function stillClock(at = 1000) {
  const own = Object.getOwnPropertyDescriptor(performance, 'now')
  Object.defineProperty(performance, 'now', { value: () => at, configurable: true, writable: true })
  return () => {
    if (own) Object.defineProperty(performance, 'now', own)
    else Reflect.deleteProperty(performance, 'now')
  }
}

/** A code family as the census hears it ask (`session/host/onDemand.ts`). */
type Demand = { get(): unknown; load(): Promise<unknown> }

/** Hears every ask of a family of `table` (`get` and `load`) until `restore`: `names` lists the
 *  families asked, sorted, whatever had arrived before. */
export function trackFamilies(table: Readonly<Record<string, Demand>> = families) {
  const asked = new Set<string>()
  const kept: (() => void)[] = []
  for (const [name, demand] of Object.entries(table)) {
    const { get, load } = demand
    demand.get = () => (asked.add(name), get.call(demand))
    demand.load = () => (asked.add(name), load.call(demand))
    kept.push(() => Object.assign(demand, { get, load }))
  }
  return {
    names: () => [...asked].sort(),
    restore: () => kept.forEach((put) => put()),
  }
}

/** Shows a fact in a difference: a text as it is, anything else as its JSON. */
const shown = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? 'nothing')

/** The first `few` of `items`, and how many more. */
function fewOf(items: readonly string[], few = 6) {
  const listed = items.slice(0, few).map((item) => `"${item}"`)
  return items.length > few ? `${listed.join(', ')} and ${items.length - few} more` : listed.join(', ')
}

/** The items of `a` that `b` lacks, counted as a multiset. */
function lacking(a: readonly string[], b: readonly string[]) {
  const left = new Map<string, number>()
  for (const item of b) left.set(item, (left.get(item) ?? 0) + 1)
  return a.filter((item) => {
    const count = left.get(item) ?? 0
    if (count) left.set(item, count - 1)
    return count === 0
  })
}

/** The difference of two lists at `path`: of records, element by element; of facts, what one lacks
 *  and the other holds, or, the same facts, the first place their order parts. */
function listDifferences(path: string, recorded: unknown[], now: unknown[], out: string[]) {
  if (recorded.some(isObject) || now.some(isObject)) {
    if (recorded.length !== now.length)
      out.push(`${path}: ${recorded.length} recorded, ${now.length} now`)
    for (let at = 0; at < Math.min(recorded.length, now.length); at++)
      censusDifferences(recorded[at], now[at], `${path}[${at}]`, out)
    return
  }
  const was = recorded.map(shown),
    is = now.map(shown)
  const lost = lacking(was, is),
    gained = lacking(is, was)
  if (lost.length || gained.length) {
    const parts = [
      lost.length ? `lost ${fewOf(lost)}` : '',
      gained.length ? `gained ${fewOf(gained)}` : '',
    ]
    out.push(`${path}: ${parts.filter(Boolean).join('; ')}`)
    return
  }
  const at = was.findIndex((item, i) => item !== is[i])
  if (at >= 0)
    out.push(`${path}: the same facts in another order, first at [${at}]: "${was[at]}" recorded, "${is[at]}" now`)
}

/**
 * Every fact of `now` that differs from `recorded`, each a sentence naming where (`path`): a key
 * present on one side alone, a value changed, a list's facts lost, gained or reordered (`listDifferences`).
 * None when the census holds.
 */
export function censusDifferences(
  recorded: unknown,
  now: unknown,
  path = 'census',
  out: string[] = [],
): string[] {
  if (Array.isArray(recorded) && Array.isArray(now)) {
    listDifferences(path, recorded, now, out)
    return out
  }
  if (isObject(recorded) && isObject(now) && !Array.isArray(recorded) && !Array.isArray(now)) {
    for (const key of [...new Set([...Object.keys(recorded), ...Object.keys(now)])].sort())
      censusDifferences(recorded[key], now[key], `${path}.${key}`, out)
    return out
  }
  if (JSON.stringify(recorded) !== JSON.stringify(now))
    out.push(`${path}: ${shown(recorded)} recorded, ${shown(now)} now`)
  return out
}

/** The golden the census compares with, beside this file. */
const CENSUS_GOLDEN = new URL('./census.golden.json', import.meta.url)

/** Whether this run records the golden (`CENSUS_RECORD=1`) rather than compares with it. */
const CENSUS_RECORDING = process.env.CENSUS_RECORD === '1'

/** The command that records the golden, said where it is missing or behind. */
const RECORD = 'CENSUS_RECORD=1 node --experimental-strip-types --test packages/sdk-browser/src/frame/slots/census.test.ts'

/** `value` as the golden holds it: its JSON read back, nothing undefined left. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value) ?? 'null')

/**
 * The census `record` of `section`'s `name` against `golden`: written there while `recording`
 * (the section's names sorted), compared otherwise — a golden that is missing, or holds no such
 * name, fails saying how to record it; one that differs fails naming every fact that moved
 * (`censusDifferences`).
 */
export function checkCensus(
  golden: URL,
  recording: boolean,
  section: string,
  name: string,
  record: unknown,
) {
  const now = asJson(record)
  const held = existsSync(golden)
    ? (JSON.parse(readFileSync(golden, 'utf8')) as Record<string, Record<string, unknown>>)
    : undefined
  if (recording) {
    const all = held ?? {}
    const names = { ...all[section], [name]: now }
    all[section] = Object.fromEntries(Object.keys(names).sort().map((key) => [key, names[key]]))
    writeFileSync(golden, `${JSON.stringify(all, null, 2)}\n`)
    return
  }
  if (!held)
    assert.fail(`No frame census at ${fileURLToPath(golden)}: record it on today's code with ${RECORD}`)
  const recorded = held[section]?.[name]
  if (recorded === undefined)
    assert.fail(`The frame census holds no ${section} "${name}": record it with ${RECORD}`)
  const differences = censusDifferences(recorded, now, `${section}.${name}`)
  if (differences.length)
    assert.fail(
      `${section} "${name}" differs from its census in ${differences.length} facts:\n${differences.slice(0, 40).join('\n')}`,
    )
}

/** The census `record` of `section`'s `name` against this folder's golden, as this run asks
 *  (`CENSUS_RECORDING`). */
export const assertCensus = (section: string, name: string, record: unknown) =>
  checkCensus(CENSUS_GOLDEN, CENSUS_RECORDING, section, name, record)
