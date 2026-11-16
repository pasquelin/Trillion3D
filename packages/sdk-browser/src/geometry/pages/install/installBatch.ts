// The batches of an installer (`installer.ts`): its pages staged, their bytes written and the passes
// run over them. Part of the page install family (`installCode.ts`), as the passes are: the CDN core
// holds the installer's shell alone, which asks for its passes and its batches together.
import { armQueue, disarmQueue, sessionReleased } from '../../../gpu/core/sessionHandle.ts'
import { yieldToEventLoop } from '../../../frame/scheduling.ts'
import { chainReady } from '../../../lighting/deferred/fullscreen.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { NO_UNIT } from '../../../../../sdk-core/src/page/format.ts'
import {
  createInstallPasses,
  INSTALL_DEPENDENCIES,
  INSTALL_JOBS,
  INSTALL_STAGING_BYTES,
  installPages,
  type DependencyList,
  type InstallPasses,
  type installStages,
  type Staged,
} from './installPasses.ts'
import type { PageInstall, PageInstaller } from './installer.ts'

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

/** The start in the pool of each other streaming page a page names vertices of — `named`, their
 *  ranks in its `list` (`PageInstall.named`), every one on it: a page naming one past it was refused
 *  before it took a place (`../pool/loadPlace.ts`, `checkDependencies`) —: none for a page that
 *  names only its own, `undefined` for a page that names no vertex. */
function namedStarts(
  s: Installer,
  named: PageInstall['named'],
  { at }: DependencyList,
  unit: number,
) {
  if (!named) return undefined
  const starts: number[] = []
  for (const rank of named) {
    const start = s.depends[at + rank - 1]
    if (start !== NO_UNIT && start !== unit) starts.push(start)
  }
  return starts
}

function addPage(s: Installer, page: PageInstall) {
  const { bytes, offset, room, unit, named, dependencies: starts } = page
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
    needs: namedStarts(s, named, list, unit / 4),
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
export function createPageInstaller(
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
