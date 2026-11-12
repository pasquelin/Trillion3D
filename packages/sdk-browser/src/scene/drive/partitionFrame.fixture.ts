// What the proofs of the partition frame share: cells that record what a frame hands them, a
// streamer that records what it is asked, an engine whose cut packs no world DAG.
import type { Engine } from '../../session/engine/types.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import { createPartitionFrame } from './partitionFrame.ts'
import { hostFramingCamera } from '../host/scan/graphObjects.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

export type Io = Parameters<PartitionCells['frame']>[1]
/** No arrival budget: what a test places never depends on the time the machine takes. */
export const budget = { admits: () => true, spend() {} }
/** An engine stand-in whose cut packs no world DAG, its first image shown. */
export const packsNoWorld = () =>
  ({ worldCells: () => undefined, initialLoad: () => false }) as unknown as Engine

/** A partition stand-in that frames, reads and closes as `own` says, and does nothing otherwise. */
export const standIn = (own: Partial<Record<keyof PartitionCells, unknown>> = {}) =>
  ({
    frame: () => false,
    decodes: () => [],
    reads: () => [],
    close() {},
    replay() {},
    ...own,
  }) as unknown as PartitionCells

/** Cells that record what a frame hands them, and ask for one cell. */
export function recording() {
  const seen: { eye: number[]; io: Io }[] = []
  const closed: PartitionCells[] = []
  const cells: PartitionCells = standIn({
    frame(eye: number[], io: Io) {
      seen.push({ eye: [...eye], io })
      io.request(['near.json'])
      return false
    },
    close: () => void closed.push(cells),
  })
  return { cells, seen, closed }
}

/** A frame's inputs over a still square camera, no world DAG and no budget, as `own` overrides. */
export const frameInputs = (
  own: Partial<Parameters<typeof createPartitionFrame>[0]> = {},
): Parameters<typeof createPartitionFrame>[0] => ({
  streamer: streamer().port,
  camera: hostFramingCamera(60, 1, 0.1, 100),
  engine: packsNoWorld(),
  budget,
  ...own,
})

/** A streamer that holds `files` by name, and records what it is asked. */
export function streamer(files: ReadonlyMap<string, Uint8Array> = new Map()) {
  const asked: [readonly string[], number][] = []
  const port = {
    readBytes: async (url: string, _signal: AbortSignal, priority: number) =>
      void asked.push([[url], priority]),
    getBytes: (url: string) => files.get(url.split('/').at(-1)!),
    failed: () => false,
    pin() {},
    unpin() {},
    admit() {},
    forget() {},
  } as unknown as PageStreaming
  return { port, asked }
}

/** A streamer whose reads never land and that lists each url it is told to let go (`unpin`): whether
 *  each is let go is all a proof reads. */
export function pendingStreamer() {
  const unpinned: string[] = []
  const port = {
    ...streamer().port,
    readBytes: () => new Promise(() => {}),
    unpin: (url: string) => void unpinned.push(url),
  } as ReturnType<typeof streamer>['port']
  return { port, unpinned }
}

/** A frame over `partitions`, followed as a session follows those it opened with
 *  (`frame/schedule/sessionFrame.ts`). */
export function frameOn(
  partitions: readonly PartitionCells[],
  inputs: Parameters<typeof createPartitionFrame>[0],
) {
  const frame = createPartitionFrame(inputs)
  frame.follow(partitions)
  return frame
}

/** An engine stand-in whose cut packs no world DAG, and that records whether a load blocks as it
 *  is told (`Engine.streamingBlocks`). */
export function blockingEngine() {
  const told: boolean[] = []
  const engine = joined(packsNoWorld(), {
    streamingBlocks: (blocks: boolean) => void told.push(blocks),
  })
  return { engine, told }
}

/** Where a test holds the frame its stand-ins call back into, once made. */
export const frameRef = () => ({}) as { step?: ReturnType<typeof createPartitionFrame> }
