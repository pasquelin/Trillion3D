import { clockStands } from '../../diagnostic/why/names.ts'
import { frameStart } from '../../frame/scheduling.ts'
import type { Uses } from './state.ts'

/**
 * THE CLOCKS A MATERIAL GRAPH READS, in seconds. `time` is the world's: what the world's clock reads
 * at the image (`EngineContext.worldClock`), the one clock the exposure's adaptation and the graphs
 * share — it stands where the host's clock stands, and is the wall clock where the engine has no world.
 * `realTime` is the image's own clock (`imageTimeMs`): the wall clock, which runs on whatever the
 * world's clock does — paused or dilated —, or a world's real seconds on a fixed time step. A `time` node
 * reads the first, or, with `ignorePause` set, the second; the panner and the rotator read the first.
 * Taken once at the start of an image (`takeGraphClocks`) and read by every pass of it — the opaque
 * resolve, the transparent pass, the fog's voxelisation, the light functions' atlas, the rasters —
 * so that all of them read one value.
 */
export interface GraphClocks {
  time: number
  realTime: number
}

/**
 * The image's own clock, in milliseconds — what an image takes for the wall clock (`takeGraphClocks`'s
 * `realTime`) and the distance field's update steps by —: the wall clock at its frame's tick
 * (`frameStart`), the time the world steps on, wherever the frame is drawn — in its tick or after
 * its rendering update —, or where the session
 * opened on it (`EngineContext.worldImageClock`) the real seconds the world's frames lived
 * (`realClock`, read in its slot), its pause and dilation aside: a world on a fixed time step lives
 * the step each frame whatever the wall clock, as the reference's `-FixedTimeStep` steps its real
 * time too, and one in reference mode stands while a reference capture draws.
 */
export const imageTimeMs = ({
  context,
}: {
  context: { worldImageClock?: boolean; realClock?: Float64Array }
}) => (context.worldImageClock && context.realClock ? context.realClock[0] * 1000 : frameStart())

/** The clocks before any image took them. */
export const newGraphClocks = (): GraphClocks => ({ time: 0, realTime: 0 })

/**
 * Takes the clocks of an image into `clocks`: the wall clock now, and the world's time in
 * `worldClock`'s slot, the wall clock again where the engine has no world (a bench, a test). The
 * world's time is read in place, never a number a call returns, which is boxed wherever the
 * optimiser does not inline the call (`docs/engine/rules-across-files.md`, "No garbage in a frame").
 */
export function takeGraphClocks(
  clocks: GraphClocks,
  worldClock: Float64Array | undefined,
  now = performance.now(),
) {
  clocks.realTime = now / 1000
  clocks.time = worldClock ? worldClock[0] : clocks.realTime
}

/** What a graph reads of the clocks (`timeReadOf`), a mask: the world's time (`WORLD_TIME`), the
 *  real one (`REAL_TIME`, a `time` node with `ignorePause`); 0 for neither. */
export const WORLD_TIME = 1
const REAL_TIME = 2

/** The clocks a graph that reads `uses` reads (`WORLD_TIME`, `REAL_TIME`), 0 for none or no graph. */
export const timeReadOf = (uses: Pick<Uses, 'time' | 'realTime'> | undefined) =>
  uses ? (uses.time ? WORLD_TIME : 0) | (uses.realTime ? REAL_TIME : 0) : 0

/** The clocks the graphs of `items` read (`timeReadOf`), each item's uses given by `usesOf` (none
 *  for an item with no graph); 0 for none, or no item. */
export function clocksReadBy<T>(
  items: readonly T[] | undefined,
  usesOf: (item: T) => Pick<Uses, 'time' | 'realTime'> | undefined,
) {
  let read = 0
  if (items) for (const item of items) read |= timeReadOf(usesOf(item))
  return read
}

/** Whether the world's time moved since the view's last image (`WebgpuRun.drawnTime`): never while
 *  the world's clock is paused, nor between two images of one step; always where the engine has no
 *  world, whose time is the wall clock. The world's time read in place, in its slot
 *  (`EngineContext.worldClock`), as `takeGraphClocks` reads it. */
export function worldTimeMoved(rt: {
  context: { worldClock?: Float64Array | undefined }
  run: { drawnTime: number }
}) {
  const clock = rt.context.worldClock
  return !clock || clock[0] !== rt.run.drawnTime
}

/** Whether what reads the clocks `read` (`timeReadOf`) changes at this image with nothing else
 *  moving: one that reads the real time always, one that reads the world's while its time moves
 *  (`worldTimeMoved`) — a paused world's stands, as Unreal's paused world draws its materials at the
 *  time it stopped —; neither while a reference stands both clocks (`clockStands`). */
export const clockMoves = (
  rt: Parameters<typeof clockStands>[0] & Parameters<typeof worldTimeMoved>[0],
  read: number,
) => !!read && !clockStands(rt) && ((read & REAL_TIME) !== 0 || worldTimeMoved(rt))
