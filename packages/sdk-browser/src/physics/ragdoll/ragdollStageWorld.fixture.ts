/**
 * The test world as a row's staging reads it (`stageWorld`), and the order its frame functions run
 * in: as each frame begins, or after the frame's steps as a page's do (`pageOrder`).
 */
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import type { Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { G, STEP, type World } from './ragdollBehaviour.fixture.ts'
import type { RagdollStageWorld } from './ragdollTypes.ts'

/** What a staging runs after each frame, told its seconds (`RagdollStageWorld.onFrame`). */
type FrameHook = (frame: { readonly delta: number }) => void

/** A test world as a staging reads it (`read`), the hooks it runs, and whether they run after each
 *  frame's steps (`pageOrder`). */
type Staged = { read: RagdollStageWorld; hooks: Set<FrameHook>; afterSteps: boolean }

/** Each test world's staging, made once (`stageWorld`). */
const staging = new WeakMap<World, Staged>()

/** `hooks` told a frame of `seconds`; a frame of no time, none. */
function tell(hooks: ReadonlySet<FrameHook>, seconds: number) {
  if (seconds > 0) for (const hook of hooks) hook({ delta: seconds })
}

/**
 * The test world as a row's staging reads it (`RagdollStageWorld`): its physics' joints and
 * vehicles (`wanted`, `driven`), its gravity and its water (`water.set`); its frames — each hook run
 * as a frame begins, told its seconds, before what that frame writes, as a page's hooks run after
 * the frame before, the steps it owes passed on, but in a world run in a page's order
 * (`pageOrder`); a frame of no time runs none.
 */
export function stageWorld(world: World): RagdollStageWorld {
  const known = staging.get(world)
  if (known) return known.read
  const hooks = new Set<FrameHook>()
  const listOf = (item: Joint | Vehicle) =>
    (item instanceof Vehicle ? world.driven : world.wanted) as Set<Joint | Vehicle>
  let water: WaterSpec | null = null
  const physics = {
    add: (item: Joint | Vehicle) => void (listOf(item).add(item), world.touch()),
    remove: (item: Joint | Vehicle) => void (listOf(item).delete(item), world.touch()),
    gravity: { x: 0, y: -G, z: 0 },
    get water() {
      return water
    },
    set water(spec: WaterSpec | null) {
      water = spec
      world.water.set(spec, 0)
    },
  }
  const onFrame = (hook: FrameHook) => {
    hooks.add(hook)
    return () => void hooks.delete(hook)
  }
  // A test world runs its frames itself.
  const read = { physics, onFrame, invalidate() {} }
  const staged: Staged = { read, hooks, afterSteps: false }
  staging.set(world, staged)
  const frame = world.frame
  world.frame = (seconds = STEP, steps = 1) => {
    if (!staged.afterSteps) tell(hooks, seconds)
    frame(seconds, steps)
  }
  return read
}

/**
 * Staged `world`'s hooks run from now on as a page's frame functions run (`onFrame`, the world's
 * frames' `dispatch`): after a frame's commands went and its steps were taken, told its seconds by
 * the function returned, called after each frame (`pacedFrame`) — no longer as each frame begins
 * (`stageWorld`). A world not staged throws.
 */
export function pageOrder(world: World) {
  const staged = staging.get(world)
  if (!staged) throw new Error('a world not staged (`stageWorld`) runs no hook')
  staged.afterSteps = true
  return (seconds: number) => tell(staged.hooks, seconds)
}
