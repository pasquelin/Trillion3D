// The recorder of a device's calls: what the census reads of the kit's device (`CensusDevice`) and the
// facts it reads off its records — a window's commands, dispatches, draws and writes in call order, the
// programs, layouts and bind groups the device made, the resources still alive, the metrics but their
// times. Read by the census's runs (`censusScene`, `censusOcclusion`, `censusPrograms`) and its proofs.
import {
  bytesOf,
  hashOf,
  hashOfData,
  isObject,
  labelOf,
  plainLabel,
  stableOf,
} from './censusData.fixture.ts'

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

/** `items` with each run of one item folded into one entry, its count after it (`label ×3`). */
export function runs(items: readonly string[]) {
  const out: string[] = []
  for (let at = 0; at < items.length;) {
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
const withoutModule = (stage: unknown) =>
  isObject(stage) ? { ...stage, module: undefined } : stage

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
