import {
  UNCLASSIFIED,
  type GpuTimeWindow,
  type TimeHandle,
  type TimeOptions,
  type TimeWindow,
} from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { WEBGPU_STAGES } from '../../diagnostic/time/stage/passDeclaration.ts'
import { READER_EVERY } from '../../diagnostic/time/gpu/cadence.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { lazyReader } from './lazyReader.ts'

/** What the stats module reads of a world's frame time (`world.diagnostic.time`). */
export interface TimedWorld {
  diagnostic?: { time: { open(options?: TimeOptions): Promise<TimeHandle> } }
}

const newNames = () => new Set<string>()

/** The stages of `gpu` and their passes added to `seen` (stage → pass names, first-seen order);
 *  true when it grew. */
function seePasses(gpu: GpuTimeWindow, seen: Map<string, Set<string>>) {
  let grew = false
  for (const [stage, { passes }] of Object.entries(gpu.stages)) {
    const names = entryOf(seen, stage, newNames)
    for (const name of Object.keys(passes)) {
      if (names.has(name)) continue
      names.add(name)
      grew = true
    }
  }
  return grew
}

/**
 * The stats module's reader of a world's frame time (`world.diagnostic.time`, one image in
 * `READER_EVERY`): open while reports ask for it (`keepOpen`, `lazyReader`: a hidden panel closes
 * it), read once a second (`read`), the window it returns kept until the next; the GPU part of the
 * last window that had a GPU sample is kept beside it, `gpuLast` while it is an earlier window's.
 * The stage and pass lists are sticky since the start, so the rows do not come and go with the
 * window. A world with no such instrument, or whose reader could not load (the family's refusal is
 * said by the world), reads none.
 */
export function timeReader(world: TimedWorld) {
  const { diagnostic } = world
  const reader = lazyReader<TimeWindow>(
    diagnostic && (() => diagnostic.time.open({ every: READER_EVERY })),
  )
  const seen = new Map<string, Set<string>>()
  let gpu: GpuTimeWindow | null = null,
    gpuLast = false,
    stages: readonly string[] = [],
    passesSeen: Record<string, readonly string[]> = {}
  return {
    keepOpen: reader.keepOpen,
    /** Reads the frames since the last read, once a second at most. */
    read(now: number) {
      const next = reader.read(now) ? reader.last() : null
      if (!next) return
      gpuLast = !next.gpu.frame && gpu !== null
      if (next.gpu.frame) gpu = next.gpu
      if (!seePasses(next.gpu, seen)) return
      stages = [...WEBGPU_STAGES, UNCLASSIFIED].filter((stage) => seen.has(stage))
      passesSeen = Object.fromEntries([...seen].map(([stage, names]) => [stage, [...names]]))
    },
    time: reader.last,
    gpu: () => gpu,
    gpuLast: () => gpuLast,
    stages: () => stages,
    passesSeen: () => passesSeen,
    /** Closes the reader: the engine records nothing more for it. */
    stop: reader.stop,
  }
}
