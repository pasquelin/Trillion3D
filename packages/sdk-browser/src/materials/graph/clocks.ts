/**
 * THE CLOCKS A MATERIAL GRAPH READS, in seconds. `time` is the world's: what the world's clock reads
 * at the image (`EngineContext.worldClock`), the one clock the exposure's adaptation and the graphs
 * share — it stands where the host's clock stands, and is the wall clock where the engine has no world.
 * `realTime` is the image's own clock (`imageTimeMs`): the wall clock, which runs on whatever the
 * world's clock does, or a world's on a fixed time step. A `time` node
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
 * `realTime`) and the distance field's update steps by —: the wall clock now, or for a world on a
 * fixed time step (`EngineContext.fixedTimeStep`) the world's clock (`worldClock`), which lives the
 * step each frame whatever the wall clock, as the reference's `-FixedTimeStep` steps its real time too.
 * In reference mode (`EngineContext.referenceClock`) it is the world's clock as well, which stands
 * while a reference capture draws its frames.
 */
export const imageTimeMs = ({
  context,
}: {
  context: { fixedTimeStep?: number; referenceClock?: boolean; worldClock?: () => number }
}) =>
  (context.fixedTimeStep === undefined && !context.referenceClock) || !context.worldClock
    ? performance.now()
    : context.worldClock() * 1000

/** The clocks before any image took them. */
export const newGraphClocks = (): GraphClocks => ({ time: 0, realTime: 0 })

/**
 * Takes the clocks of an image into `clocks`: the wall clock now, and the world's time from
 * `worldClock`, the wall clock again where the engine has no world (a bench, a test).
 */
export function takeGraphClocks(
  clocks: GraphClocks,
  worldClock: (() => number) | undefined,
  now = performance.now(),
) {
  clocks.realTime = now / 1000
  clocks.time = worldClock?.() ?? clocks.realTime
}
