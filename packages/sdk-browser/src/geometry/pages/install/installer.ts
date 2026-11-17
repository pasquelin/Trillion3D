import { GEOMETRY_PAGE_MAGIC } from '../../../../../sdk-core/src/page/format.ts'
import { opensWithMagic } from '../../../../../sdk-core/src/page/pageMagic.ts'
import { families } from '../../../session/host/families.ts'
import type * as InstallCode from './installCode.ts'

/** Whether `bytes` open on a `WGP3` geometry page's magic: a page on disk, which the install pass
 *  transcodes into the pool; any other page — a voxel brick, an index page — is written as it is. */
export const isGeometryPage = (bytes: Uint8Array) => opensWithMagic(bytes, GEOMETRY_PAGE_MAGIC)

/** A page to install: its bytes on disk, the byte of the pool it takes and the bytes it may take
 *  there, the byte its streaming page starts at, and `dependencies`, which gives the byte each
 *  streaming page of that streaming page's list of dependencies starts at — `undefined` for one not
 *  resident, whose vertices no page names. The list is the streaming page's, not the page's: it is
 *  asked once for each streaming page of a batch, by its first page. `named` are the streaming pages
 *  of that list the page names vertices of, by their rank in it from 1, as its load read them from
 *  its bytes (`../pool/namedRanks.ts`); `undefined` for a page that names no vertex. */
export type PageInstall = {
  bytes: Uint8Array
  offset: number
  room: number
  unit: number
  named: readonly number[] | undefined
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
  /** `undefined` once the passes' code has arrived and both passes are compiled, else a promise
   *  that settles when they are (and rejects `FAMILY_LOAD_FAILED` when the code cannot be fetched,
   *  the device's refusal when it refuses a pass): what an asynchronous flow awaits before its
   *  first `add`, so no page is staged — and taken as resident — before the passes can write it;
   *  no frame waits for them after the session's first image (`installStages`). */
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

/** The installer of a pool, whose buffer is `pool()` at the time of a pass (it is replaced when it
 *  grows): its passes compiled off the frame as soon as their code has arrived (`installStages`), so
 *  that the first page finds them compiled; its buffers made at its first page, so that a pool that
 *  installs none holds none. The code — the passes and the batches that run them
 *  (`installBatch.ts`) — is a family chunk (`pageInstall`), started with the installer: a flow that
 *  adds pages awaits `ready()` first, after the fetch of the page it adds, which takes longer. */
export function lazyInstaller(device: GPUDevice, pool: () => GPUBuffer): PageInstaller {
  let built:
    { code: typeof InstallCode; stages: ReturnType<typeof InstallCode.installStages> } | undefined
  let made: Omit<PageInstaller, 'prepare' | 'ready'> | undefined
  let disposed = false
  const builtOf = (code: typeof InstallCode) =>
    (built ??= { code, stages: code.installStages(device) })
  const build = (code: typeof InstallCode) => {
    if (!disposed) builtOf(code)
  }
  // Started now; a refusal is told by the family and surfaces at `ready` and `prepare`.
  families.pageInstall.load().then(build, () => undefined)
  /** Settles once the code arrived and both passes compiled; none are made for an installer
   *  disposed meanwhile. */
  const compiled = async () => {
    const code = await families.pageInstall.load()
    if (!disposed) await builtOf(code).stages.prepare()
  }
  return {
    prepare: compiled,
    ready: () => (built?.stages.ready ? undefined : compiled()),
    add(page) {
      if (disposed) return
      // A page staged before both passes compiled would be taken as resident unwritten (`ready`).
      if (!built?.stages.ready) throw new Error('INSTALL_PASSES_NOT_READY')
      made ??= built.code.createPageInstaller(device, pool, built.stages)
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
