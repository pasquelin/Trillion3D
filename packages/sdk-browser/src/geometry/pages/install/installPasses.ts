import { computeBufferEntry, computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { askedPipelines } from '../../../lighting/deferred/askedPipelines.ts'
import { uniformStride } from '../../../session/memory/pools.ts'
import { PAGE_INSTALL_LEVELS, PAGE_JOB_WORDS, PAGE_JOBS_HEADER_WORDS } from './installLayout.ts'
import { PAGE_LINK_WGSL, PAGE_TRANSCODE_WGSL } from './transcodeWgsl.ts'

/** The bytes of the staging buffer: the pages on disk waiting for their pass. */
export const INSTALL_STAGING_BYTES = 4 << 20

/** The pages one batch installs at most: a job table of this many entries. */
export const INSTALL_JOBS = 512

/** The words of the table that tells where the streaming pages a streaming page depends on start in
 *  the pool, one list for each streaming page of a batch. */
export const INSTALL_DEPENDENCIES = 1 << 16

/** The list of a streaming page's dependencies in the dependencies table: where it starts, and how
 *  many entries it has. */
export type DependencyList = { at: number; count: number }

/** A page staged: where its bytes lie in the staging buffer and in the pool, in words, the streaming
 *  page it lies in, its streaming page's list of dependencies, and — for a page that names vertices
 *  — the start in the pool of each streaming page of that list it names vertices of (none for a
 *  page that names only its own streaming page or itself). `length` is no pass's: the test
 *  kit's replay of the passes slices the staging buffer by it. */
export type Staged = {
  src: number
  dst: number
  room: number
  length: number
  unit: number
  list: DependencyList
  needs: readonly number[] | undefined
}

/** The level each page of `pages` installs at: 0 for one that names no vertex, else one past the
 *  greatest level of the streaming pages it names vertices of — a streaming page's level being the
 *  greatest of its pages that name vertices —, so 1 for a page that names no other streaming page.
 *  The clusters a page names are complete once every page of those streaming pages is. */
function installLevels(pages: readonly Staged[]) {
  const named = new Map<number, Set<number>>()
  for (const { unit, needs } of pages) {
    if (!needs) continue
    let set = named.get(unit)
    if (!set) named.set(unit, (set = new Set()))
    for (const start of needs) set.add(start)
  }
  const levels = new Map<number, number>()
  // `path` holds the streaming pages being resolved: one that names itself again is a chain no
  // compiled page makes, cut where it closes.
  const path = new Set<number>()
  const levelOf = (unit: number): number => {
    const needs = named.get(unit)
    if (!needs || path.has(unit)) return 0
    let level = levels.get(unit)
    if (level === undefined) {
      path.add(unit)
      level = 1
      for (const start of needs) level = Math.max(level, 1 + levelOf(start))
      path.delete(unit)
      levels.set(unit, level)
    }
    return level
  }
  return pages.map((page) => (page.needs ? levelOf(page.unit) : 0))
}

/** What the passes and their buffers are labelled by. @internal */
export const INSTALL_LABEL = 'Trillion3D page install'

/** What hears a refusal of a pass as it compiles: nothing — it is one rejection of `prepare`, said
 *  by name where the pool is granted, and of the load of a page that waits for the passes
 *  (`PageInstaller.ready`). */
const refusalSaidByPrepare = () => undefined

/** The bind group layout of both passes and the passes themselves — the transcode and the link —,
 *  compiled off the frame as soon as their code (the `pageInstall` family) has arrived, swapped in
 *  (`askedPipelines`): arrived before the session's first image, which waits for them, they are
 *  asked; arrived after it, they are started, no frame held, a page's read and a flush waiting for
 *  them on the ledger (`swapsSettled`), and a page's load waiting for them before it stages a page
 *  (`PageInstaller.ready`). A refusal of the device is one rejection of `prepare`, never a throw in
 *  the load of a page. */
export function installStages(device: GPUDevice) {
  const layout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(0, 'read-only-storage'),
      computeBufferEntry(1, 'read-only-storage'),
      computeBufferEntry(2, 'storage'),
      computeBufferEntry(3, 'read-only-storage'),
      computeUniformEntry(4, { hasDynamicOffset: true, minBindingSize: 4 }),
    ],
  })
  const swapped = askedPipelines(device, refusalSaidByPrepare, true)
  const stage = (module: GPUShaderModule, entryPoint: string) =>
    swapped.compute(module, layout, entryPoint, `${INSTALL_LABEL} ${entryPoint}`)
  const transcode = stage(
    device.createShaderModule({ label: INSTALL_LABEL, code: PAGE_TRANSCODE_WGSL }),
    'transcode',
  )
  const link = stage(
    device.createShaderModule({ label: INSTALL_LABEL, code: PAGE_LINK_WGSL }),
    'link',
  )
  return {
    layout,
    transcode,
    link,
    /** Whether both passes are compiled: a pure read, it starts nothing. */
    get ready() {
      return transcode.ready && link.ready
    },
    prepare: async () => void (await Promise.all([transcode.prepare(), link.prepare()])),
  }
}

/** What the passes run on: their stages, their buffers, the dependency lists of the batch and the
 *  groups they met. */
export interface InstallPasses {
  device: GPUDevice
  pool: () => GPUBuffer
  layout: GPUBindGroupLayout
  first: ReturnType<typeof installStages>['transcode']
  second: ReturnType<typeof installStages>['link']
  staging: GPUBuffer
  table: GPUBuffer
  dependencies: GPUBuffer
  levels: GPUBuffer
  stride: number
  jobs: Uint32Array<ArrayBuffer>
  depends: Uint32Array<ArrayBuffer>
  dependsUsed: number
  /** Where each level starts in the jobs, and where the next job of each goes: kept, as `jobs`. */
  starts: Uint32Array<ArrayBuffer>
  rank: Uint32Array<ArrayBuffer>
  /** The groups of each pool buffer the installer met: a pool is replaced when it grows. */
  groups: WeakMap<GPUBuffer, GPUBindGroup>
}

/** The passes on `device` over the pool `pool()`: their buffers — the pages staged, the jobs, the
 *  dependencies, and the level a dispatch of the second pass installs, one word each at a dynamic
 *  offset. */
export function createInstallPasses(
  device: GPUDevice,
  pool: () => GPUBuffer,
  { layout, transcode: first, link: second }: ReturnType<typeof installStages>,
): InstallPasses {
  const buffer = (name: string, size: number, usage: GPUBufferUsageFlags) =>
    device.createBuffer({ label: `${INSTALL_LABEL} ${name}`, size, usage })
  const stored = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    jobWords = PAGE_JOBS_HEADER_WORDS + INSTALL_JOBS * PAGE_JOB_WORDS,
    stride = uniformStride(device.limits)
  const levels = buffer(
    'levels',
    PAGE_INSTALL_LEVELS * stride,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  )
  const numbers = new Uint32Array((PAGE_INSTALL_LEVELS * stride) / 4)
  for (let level = 0; level < PAGE_INSTALL_LEVELS; level++) numbers[(level * stride) / 4] = level
  device.queue.writeBuffer(levels, 0, numbers)
  return {
    device,
    pool,
    layout,
    first,
    second,
    staging: buffer('staging', INSTALL_STAGING_BYTES, stored),
    table: buffer('jobs', jobWords * 4, stored),
    dependencies: buffer('dependencies', INSTALL_DEPENDENCIES * 4, stored),
    levels,
    stride,
    jobs: new Uint32Array(jobWords),
    depends: new Uint32Array(INSTALL_DEPENDENCIES),
    dependsUsed: 0,
    starts: new Uint32Array(PAGE_INSTALL_LEVELS + 1),
    rank: new Uint32Array(PAGE_INSTALL_LEVELS + 1),
    groups: new WeakMap(),
  }
}

/** The group of the installer's buffers over pool buffer `buffer`, made once. */
function groupOver(s: InstallPasses, buffer: GPUBuffer) {
  let group = s.groups.get(buffer)
  if (!group)
    s.groups.set(
      buffer,
      (group = s.device.createBindGroup({
        label: INSTALL_LABEL,
        layout: s.layout,
        entries: [
          { binding: 0, resource: { buffer: s.staging } },
          { binding: 1, resource: { buffer: s.table } },
          { binding: 2, resource: { buffer } },
          { binding: 3, resource: { buffer: s.dependencies } },
          { binding: 4, resource: { buffer: s.levels, size: 4 } },
        ],
      })),
    )
  return group
}

/** The jobs of `pages` written by level, each level in the pages' order, the first of each in the
 *  header, the end of the last after it; the offsets where each level starts. */
function writeJobs(s: InstallPasses, pages: readonly Staged[], level: readonly number[]) {
  const { jobs, device, starts, rank } = s
  starts.fill(0)
  for (const l of level) starts[l + 1]++
  for (let l = 0; l < PAGE_INSTALL_LEVELS; l++) starts[l + 1] += starts[l]
  jobs.set(starts, 0)
  rank.set(starts)
  pages.forEach(({ src, dst, room, length, unit, list }, i) => {
    const at = PAGE_JOBS_HEADER_WORDS + rank[level[i]]++ * PAGE_JOB_WORDS
    jobs[at] = src
    jobs[at + 1] = dst
    jobs[at + 2] = room
    jobs[at + 3] = length
    jobs[at + 4] = unit
    jobs[at + 5] = list.at
    jobs[at + 6] = list.count
  })
  const words = PAGE_JOBS_HEADER_WORDS + pages.length * PAGE_JOB_WORDS
  device.queue.writeBuffer(s.table, 0, jobs, 0, words)
  if (s.dependsUsed) device.queue.writeBuffer(s.dependencies, 0, s.depends, 0, s.dependsUsed)
  return starts
}

/** The passes over `pages`, whose levels are `level`, all below `PAGE_INSTALL_LEVELS`: both
 *  compiled, as no page is staged before they are (`PageInstaller.ready`). */
function submit(s: InstallPasses, pages: readonly Staged[], level: readonly number[]) {
  const { device } = s
  const first = s.first.get()!,
    second = s.second.get()!
  const group = groupOver(s, s.pool())
  const starts = writeJobs(s, pages, level)
  const encoder = device.createCommandEncoder({ label: INSTALL_LABEL })
  const pass = encoder.beginComputePass({ label: INSTALL_LABEL })
  pass.setPipeline(first)
  pass.setBindGroup(0, group, [0])
  pass.dispatchWorkgroups(pages.length)
  pass.setPipeline(second)
  // The pages that name vertices, a level at a time: level 0 holds those that name none.
  for (let l = 1; l < PAGE_INSTALL_LEVELS; l++) {
    const count = starts[l + 1] - starts[l]
    if (!count) continue
    pass.setBindGroup(0, group, [l * s.stride])
    pass.dispatchWorkgroups(count)
  }
  pass.end()
  device.queue.submit([encoder.finish()])
}

/** The passes over `pages`; a chain of streaming pages longer than the levels the tables hold —
 *  none a compiled page makes — goes in turns, each submitted after the one it names vertices of. */
export function installPages(s: InstallPasses, pages: readonly Staged[]): void {
  const level = installLevels(pages)
  if (level.every((l) => l < PAGE_INSTALL_LEVELS)) return submit(s, pages, level)
  const now = pages.map((_, i) => i).filter((i) => level[i] < PAGE_INSTALL_LEVELS)
  submit(
    s,
    now.map((i) => pages[i]),
    now.map((i) => level[i]),
  )
  installPages(
    s,
    pages.filter((_, i) => level[i] >= PAGE_INSTALL_LEVELS),
  )
}
