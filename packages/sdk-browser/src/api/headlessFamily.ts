import { families } from '../session/host/families.ts'
import type { WorldOptions } from '../session/world/options.ts'
import type { WorldTarget } from '../session/world/target.ts'
import type { World } from '../session/world/world.ts'

/**
 * The headless worlds, loaded (`headless()`): worlds a page ticks by hand, which draw, sound and
 * simulate nothing — what a test, a tool or a server makes where no GPU is, in Node or in a page.
 * They stand where Unreal's test world stands (`FTestWorldWrapper::CreateTestWorld`, made by
 * `UWorld::CreateWorld(Type, false)` and ticked by `TickTestWorld`), which keeps its scenes: a
 * render scene, drawn on the null RHI where there is no GPU, and a physics scene that does not
 * simulate (`ShouldSimulatePhysics(false)`). This engine's render scene is a session on a WebGPU
 * device, so a headless world, holding none, opens none; its physics, which would not simulate,
 * starts no session (no Jolt, no worker); its sound plays nothing, as Unreal's world that allows no
 * audio playback (`AllowAudioPlayback(false)`).
 */
export interface Headless {
  /**
   * Creates a headless world, `createWorld`'s own: the same world — its scene, camera, settings by
   * rule, quality and physics, each written and read as any world's, by its members and by name
   * (`fields()`), the page's settings over the quality preset's —, which holds no device and asks
   * none, runs no hardware benchmark, opens no session, prepares nothing of its scene for one,
   * starts no physics session (`world.physics` holds its fields, on or off) and plays no sound
   * (`world.listener` holds its settings, the sounds theirs). `render()` ticks it at once: its
   * clock (`fixedTimeStep` for a step of its own), its controller — unless its page leads it
   * (`interactive: false`) and steps it, as in a world that draws —, clips and sequences, and its
   * `beforeFrame` and `onFrame` hooks, as a frame of its loop does, drawing nothing; `awaitPages`
   * resolves at once, and what reads a session or the physics' session — a capture, a material of
   * the session, an inspection, an exact ray, an overlap — is refused (`HEADLESS_WORLD`). It
   * opens synchronously; `dispose` lets go of everything it took — its listeners, its timers — as
   * any world's does. The same signature as `createWorld`: it stands in its place wherever a world
   * is made.
   * @param target - The canvas whose size the world reads and whose events its controls hear; none,
   *   a canvas of its own, 300 × 150, in no document.
   * @param options - `createWorld`'s options, read as it reads them; `device` is refused.
   * @throws TypeError for a `device`: a headless world draws on none. As `createWorld`, for an
   *   option it refuses.
   * @example const { createWorld } = await headless()
   * const world = createWorld(null, { physics: { simulationRange: 80 }, fixedTimeStep: 10 })
   * world.physics.timeScale = 0.5
   * world.render() // one tick of 10 ms
   * world.dispose()
   */
  createWorld(target?: WorldTarget | null, options?: WorldOptions): World
}

/**
 * Loads the headless worlds, once: a family of its own, fetched by the first call, as Unreal keeps
 * its automation out of a shipping build — a page that makes none never downloads it.
 * @returns The headless worlds (`Headless`), the same object at every call.
 * @throws EngineError `FAMILY_LOAD_FAILED` where the family could not load; a later call tries
 *   again.
 * @example const { createWorld } = await headless()
 * const world = createWorld(null, { quality: { preset: 'smooth' } })
 */
export async function headless(): Promise<Headless> {
  return (await families.headless.load()).headless
}
