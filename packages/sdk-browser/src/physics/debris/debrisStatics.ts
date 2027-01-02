import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { resolveShape } from '../../../../sdk-core/src/physics/shape.ts'
import type { DebrisDriver } from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { MadeBody } from '../bodies/bodies.ts'
import { libraryBody, stopsDebris } from './debrisBodies.ts'

/** Why no debris may fly among the page's bodies that stop them; none where they may. */
const refusalOf = (moving: ReadonlySet<number>, unnamed: ReadonlySet<number>) =>
  moving.size
    ? 'a body that moves stops debris, which the GPU meets on static bodies alone'
    : unnamed.size
      ? 'a static body has a shape the GPU cannot meet (a tapered cylinder, or a height field with a height that is no number or materials with a friction of their own)'
      : undefined

/** Static body `mesh`, slot `index`, given to the `running` driver, made as `made` says where it is
 *  new; noted in `unnamed` where the library has no shape for it. */
function giveStatic(
  running: DebrisDriver,
  index: number,
  mesh: Bodied,
  unnamed: Set<number>,
  made?: Pick<MadeBody, 'pose' | 'shape'>,
) {
  const pose = made?.pose ?? worldPoseOf(mesh)
  const { geometry, physics, name } = mesh
  let body: ReturnType<typeof libraryBody>
  try {
    const shape = made?.shape ?? resolveShape(geometry, pose.scale, 'static', physics.shape, name)
    body = libraryBody(mesh, { pose, shape })
  } catch (error) {
    // What the page's arrays hold now is no shape: the module keeps the last that was one.
    if (!(error instanceof EngineError)) throw error
  }
  if (body) running.addStatic(index, body)
  else unnamed.add(index)
}

/**
 * The page's bodies that stop debris, by slot: the static ones, given to the GPU driver as they stand,
 * and what the driver cannot meet — a body that moves, a shape it has no name for —, which keeps every
 * debris in the module (`refusal`). `driver` is the one running, if any: one that starts is given them
 * all (`given`).
 */
export function createDebrisStatics(
  meshes: readonly (Bodied | null)[],
  driver: () => DebrisDriver | undefined,
) {
  const still = new Set<number>(),
    moving = new Set<number>(),
    /** The static ones the library has no shape for. */
    unnamed = new Set<number>(),
    /** Those the page moved or wrote since the driver was given them. */
    stale = new Set<number>()
  const give = (index: number, made?: Pick<MadeBody, 'pose' | 'shape'>) => {
    const mesh = meshes[index],
      running = driver()
    if (mesh && running) giveStatic(running, index, mesh, unnamed, made)
  }
  /** Slot `index` holds no body that stops debris any more; whether the driver met it. */
  const left = (index: number) => {
    moving.delete(index)
    unnamed.delete(index)
    stale.delete(index)
    if (!still.delete(index)) return false
    driver()?.removeStatic(index)
    return true
  }
  /** Slot `index` holds a body, made as `made` says where it is new. */
  const joined = (index: number, made?: Pick<MadeBody, 'pose' | 'shape'>) => {
    const p = meshes[index]?.physics
    if (!p || !stopsDebris(p)) return
    if (p.type !== 'static') return void moving.add(index)
    still.add(index)
    give(index, made)
  }
  return {
    joined,
    left,
    /** The page moved or wrote slot `index`'s body: the driver is given it again (`settle`). */
    touched: (index: number) => void (still.has(index) && stale.add(index)),
    /** The driver just started is given every static body. */
    given: () => still.forEach((index) => give(index)),
    /** Those the page touched given again; whether there were any. */
    settle() {
      if (!stale.size) return false
      for (const index of [...stale]) {
        left(index)
        joined(index)
      }
      return true
    },
    /** `refusalOf`. */
    refusal: () => refusalOf(moving, unnamed),
  }
}
