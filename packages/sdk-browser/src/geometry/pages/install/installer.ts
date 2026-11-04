import { armQueue, disarmQueue, sessionReleased } from '../../../gpu/core/sessionHandle.ts'
import { yieldToEventLoop } from '../../../frame/scheduling.ts'
import { chainReady } from '../../../lighting/deferred/fullscreen.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { GEOMETRY_PAGE_MAGIC, NO_UNIT } from '../../../../../sdk-core/src/page/format.ts'
import { opensWithMagic } from '../../../../../sdk-core/src/page/pageMagic.ts'
import { namedRanks } from './namedRanks.ts'
import {
  createInstallPasses,
  INSTALL_DEPENDENCIES,
  INSTALL_JOBS,
  INSTALL_STAGING_BYTES,
  installPages,
  installStages,
  type DependencyList,
  type InstallPasses,
  type Staged,
} from './installPasses.ts'
import { families } from '../../../session/host/families.ts'
import type * as InstallCode from './transcodeWgsl.ts'

/** Whether `bytes` open on a `WGP3` geometry page's magic: a page on disk, which the install pass
 *  transcodes into the pool; any other page — a voxel brick, an index page — is written as it is. */
export const isGeometryPage = (bytes: Uint8Array) => opensWithMagic(bytes, GEOMETRY_PAGE_MAGIC)

/** A page to install: its bytes on disk, the byte of the pool it takes and the bytes it may take
 *  there, the byte its streaming page starts at, and `dependencies`, which gives the byte each
 *  streaming page of that streaming page's list of dependencies starts at — `undefined` for one not
 *  resident, whose vertices no page names. The list is the streaming page's, not the page's: it is
 *  asked once for each streaming page of a batch, by its first page. */
type PageInstall = {
  bytes: Uint8Array
  offset: number
  room: number
  unit: number
  dependencies: () => readonly (number | undefined)[]
}

/**
 * THE INSTALL OF A PAGE: its bytes on disk written into the pool, transcoded into the resident
 * page the shaders read (`transcodeWgsl.ts`). `add` stages a page; `flush` runs the passes over
 * every page staged: the first, a workgroup a page, writes every page but the vertices it names;
 * the second, a level of pages a dispatch, copies those from the clusters they name, each level
 * after the pages of the streaming pages its pages name vertices of, as far as they are staged
 * too. A page staged is written at its turn of the queue: whatever a session submits after `add`,
 * whoever submits it, reads the page installed — the session's queue sends the batch ahead of it
 * (`armQueue`) —; on a device that is no session's handle, what is submitted after the turn of
 * microtasks that staged it.
 */
export type PageInstaller = {
  add(page: PageInstall): void
  /** Settles once both passes are compiled; rejects when the device refuses one or the passes'
   *  code (the `pageInstall` family) cannot be fetched. */
  prepare(): Promise<void>
  /** `undefined` once the passes' code has arrived, else a promise that settles when it has (and
   *  rejects `FAMILY_LOAD_FAILED` when it cannot): what an asynchronous flow awaits before its
   *  first `add`. */
  ready(): Promise<void> | undefined
  /** Runs the passes over the pages staged, if any. */
  flush(): void
  /** Runs the passes if a page staged is to be written at byte `offset`, or lies in a streaming page
   *  that depends on the one starting at byte `start`: a page given up there leaves before the page
   *  that takes its place is staged, and one dispatch writes the two in no order; and the clusters
   *  a page staged may name are still there when its pass reads them, at the start its list holds. */
  flushAt(offset: number, start: number): void
  /** Releases the installer's buffers; a page staged and not flushed is dropped. */
  dispose(): void
}

/** The bytes the array of a batch's pages starts with: a page or a few. */
const FIRST_STAGED_BYTES = 1 << 16

/** What the installer keeps beside its passes: the batch being staged. */
interface Installer extends InstallPasses {
  /** The bytes of the pages of the batch, one after the other from the first: what the staging
   *  buffer takes whole when the batch goes, one write however many pages it holds. Grown as a batch
   *  asks, up to `INSTALL_STAGING_BYTES`. */
  stagedBytes: Uint8Array<ArrayBuffer>
  batch: Staged[]
  /** The list of dependencies of each streaming page of the batch, by the byte it starts at. */
  lists: Map<number, DependencyList>
  /** The words of the pool the batch rests on: where its pages go, and where the streaming pages
   *  of its lists start (`flushAt`). */
  busy: Set<number>
  used: number
  /** What sends the batch, ahead of the session's next submit while a page is staged (`armQueue`). */
  send: () => void
  /** Whether a task to send the batch is on its way: one at a time, closing the batch then open. */
  taskDue: boolean
  /** Whether a send follows the passes' compile: one at a time, however many submits wait. */
  compileDue: boolean
}

/** The batch gone: nothing staged, nothing left for the session's queue to send. */
function emptied(s: Installer) {
  s.batch.length = s.used = s.dependsUsed = 0
  s.lists.clear()
  s.busy.clear()
  disarmQueue(s.device, s.send)
}

/** Runs the batch and empties it; whether it is empty: a batch whose passes are not compiled stays
 *  staged (asked now), armed on the queue, and goes at the next flush or submit, or once they are;
 *  one of a session released goes nowhere, its queue sending nothing and its encoders refused. */
function flush(s: Installer) {
  if (!s.batch.length) return true
  if (sessionReleased(s.device)) {
    emptied(s)
    return true
  }
  if (!chainReady(s.first, s.second)) {
    armQueue(s.device, s.send)
    if (!s.compileDue) {
      s.compileDue = true
      void s
        .compiled()
        .then(s.send, () => undefined)
        .finally(() => {
          s.compileDue = false
        })
    }
    return false
  }
  // Off the queue first: the passes' own submit goes through it.
  disarmQueue(s.device, s.send)
  try {
    s.device.queue.writeBuffer(s.staging, 0, s.stagedBytes, 0, s.used)
    installPages(s, s.batch)
  } finally {
    emptied(s)
  }
  return true
}

/** Room for a page: the batch flushed; one that cannot be (passes not compiled) leaves none. */
function flushForRoom(s: Installer) {
  if (!flush(s)) throw new Error('INSTALL_PASSES_NOT_COMPILED')
}

/** The dependency list of the streaming page `unit`, made once per batch. */
function listFor(s: Installer, unit: number, starts: () => readonly (number | undefined)[]) {
  let list = s.lists.get(unit)
  if (!list) {
    const listed = starts()
    if (listed.length > INSTALL_DEPENDENCIES) throw new Error('INSTALL_PAGE_TOO_LARGE')
    if (s.dependsUsed + listed.length > INSTALL_DEPENDENCIES) flushForRoom(s)
    list = { at: s.dependsUsed, count: listed.length }
    listed.forEach((start, i) => {
      s.depends[s.dependsUsed + i] = start === undefined ? NO_UNIT : start / 4
      if (start !== undefined) s.busy.add(start / 4)
    })
    s.dependsUsed += listed.length
    s.lists.set(unit, list)
  }
  return list
}

/** `bytes` at the end of the batch's, the array grown when they do not fit. */
function keepBytes(s: Installer, bytes: Uint8Array) {
  const end = s.used + bytes.byteLength
  if (end > s.stagedBytes.length) {
    const grown = new Uint8Array(clamp(2 * s.stagedBytes.length, end, INSTALL_STAGING_BYTES))
    grown.set(s.stagedBytes.subarray(0, s.used))
    s.stagedBytes = grown
  }
  s.stagedBytes.set(bytes, s.used)
}

/** The start in the pool of each other streaming page `bytes` names vertices of, its `list` read:
 *  none for a page that names only its own, `undefined` for a page that names no vertex. */
function namedStarts(s: Installer, bytes: Uint8Array, { at, count }: DependencyList, unit: number) {
  const ranks = namedRanks(bytes)
  if (!ranks) return undefined
  const starts: number[] = []
  for (const rank of ranks) {
    const start = rank <= count ? s.depends[at + rank - 1] : NO_UNIT
    if (start !== NO_UNIT && start !== unit) starts.push(start)
  }
  return starts
}

function addPage(s: Installer, page: PageInstall) {
  const { bytes, offset, room, unit, dependencies: starts } = page
  if (bytes.byteLength % 4 || offset % 4 || room % 4 || unit % 4)
    throw new Error('INSTALL_PAGE_UNALIGNED')
  const size = bytes.byteLength
  if (size > INSTALL_STAGING_BYTES) throw new Error('INSTALL_PAGE_TOO_LARGE')
  if (s.batch.length === INSTALL_JOBS || s.used + size > INSTALL_STAGING_BYTES) flushForRoom(s)
  const list = listFor(s, unit, starts)
  keepBytes(s, bytes)
  s.batch.push({
    src: s.used / 4,
    dst: offset / 4,
    room: room / 4,
    length: size / 4,
    unit: unit / 4,
    list,
    needs: namedStarts(s, bytes, list, unit / 4),
  })
  s.busy.add(offset / 4)
  s.used += size
  if (s.batch.length > 1) return
  // Ahead of whatever the session submits next, and by the next task at the latest. A device that
  // is no session's handle has no queue to guard: the page goes at the end of this turn of microtasks.
  if (!armQueue(s.device, s.send)) queueMicrotask(s.send)
  else if (!s.taskDue) {
    s.taskDue = true
    void yieldToEventLoop().then(() => {
      s.taskDue = false
      s.send()
    })
  }
}

/**
 * The installer the engine runs on the GPU. The pages come one after the other, each behind the
 * last in the pool's chain of `await`s (`../pool/load.ts`), so a microtask apart: a batch stays open
 * across the microtasks of a task, its bytes kept here, and goes — one write of its bytes, one pass
 * however many pages it holds — when `INSTALL_JOBS` pages or the staging buffer's bytes are staged,
 * at the first task after its first page, at `flush` and `flushAt`, and before anything else the
 * session submits or waits for (`armQueue`), the queue's order staying page first, reader after.
 * The staging buffer is rewritten once the passes are submitted, the queue ordering its reads
 * before the next writes.
 */
function createPageInstaller(
  device: GPUDevice,
  pool: () => GPUBuffer,
  stages: ReturnType<typeof installStages>,
): Omit<PageInstaller, 'prepare' | 'ready'> {
  const s: Installer = {
    ...createInstallPasses(device, pool, stages),
    stagedBytes: new Uint8Array(FIRST_STAGED_BYTES),
    batch: [],
    lists: new Map<number, DependencyList>(),
    busy: new Set<number>(),
    used: 0,
    send: () => void flush(s),
    taskDue: false,
    compileDue: false,
  }
  return {
    add: (page) => addPage(s, page),
    flush: s.send,
    flushAt(offset, start) {
      if (s.busy.has(offset / 4) || s.busy.has(start / 4)) s.send()
    },
    dispose() {
      emptied(s)
      s.staging.destroy()
      s.table.destroy()
      s.dependencies.destroy()
      s.levels.destroy()
    },
  }
}

/** The installer of a pool, whose buffer is `pool()` at the time of a pass (it is replaced when it
 *  grows): its passes asked off the frame as soon as their code has arrived, so that the first page
 *  finds them compiled; its buffers made at its first page, so that a pool that installs none holds
 *  none. The code is a family chunk (`pageInstall`), started with the installer: a flow that adds
 *  pages awaits `ready()` first, after the fetch of the page it adds, which takes longer. */
export function lazyInstaller(device: GPUDevice, pool: () => GPUBuffer): PageInstaller {
  let stages: ReturnType<typeof installStages> | undefined
  let made: Omit<PageInstaller, 'prepare' | 'ready'> | undefined
  let disposed = false
  const stagesOf = (code: typeof InstallCode) => (stages ??= installStages(device, code))
  const build = (code: typeof InstallCode) => {
    if (!disposed) stagesOf(code)
  }
  // Started now; a refusal is told by the family and surfaces at `ready` and `prepare`.
  families.pageInstall.load().then(build, () => undefined)
  return {
    prepare: async () => {
      const code = await families.pageInstall.load()
      await stagesOf(code).prepare()
    },
    ready: () => (stages ? undefined : families.pageInstall.load().then(build)),
    add(page) {
      if (disposed) return
      if (!stages) throw new Error('INSTALL_PASSES_NOT_READY')
      made ??= createPageInstaller(device, pool, stages)
      made.add(page)
    },
    flush: () => made?.flush(),
    flushAt: (offset, start) => made?.flushAt(offset, start),
    dispose: () => {
      disposed = true
      made?.dispose()
      made = undefined
    },
  }
}
