// The modules an emitter's step and draw compile (`stepWgsl.ts`, `particlesWgsl.ts`): read from what
// its spawn holds, so a module it does not use costs no shader work, and emitters of the same set
// share one program — as Niagara compiles one script per emitter, from its stack.
import type { ResolvedSpawn } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { rangeOf } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ShapeKind } from './spawnWgsl.ts'

/** The step's modules: the shape a newborn is drawn in, and each force or end it runs. */
export interface StepModules {
  shape: ShapeKind
  /** A drag, or a wind it pulls toward: the exact exponential move. */
  drag: boolean
  curlNoise: boolean
  attractor: boolean
  vortex: boolean
  /** The speed over life, read from the curves' table. */
  speedCurve: boolean
  killVolume: boolean
  /** The collision with the scene's depth (`collisionWgsl.ts`): its program binds the depth. */
  collision: boolean
}

/** The draw's modules: the colour by its curve (else the `fade`), the size by its curve, a turn
 *  over the life — at the spin's rate, or by its curve —, a sprite along its velocity, its
 *  picture's frames, and its sorted order. */
export interface DrawModules {
  colorCurve: boolean
  sizeCurve: boolean
  spin: 'none' | 'rate' | 'curve'
  /** Velocity-aligned (`ParticleBirth.align`), stretched by `stretch`. */
  align: boolean
  /** How its picture's frame goes (`ParticleFlipbook.mode`); none, a round disc. */
  flipbook: 'none' | 'life' | 'rate' | 'random'
  /** Each frame blended into the next (`ParticleFlipbook.blend`). */
  frameBlend: boolean
  /** Drawn in the order its list holds (`depthSortWgsl.ts`): sorted (`ParticleBirth.sort`), or a
   *  ribbon's, its birth order. */
  sorted: boolean
  /** Drawn as one ribbon (`ParticleBirth.ribbon`), its picture along it by segment or by age. */
  ribbon: 'none' | 'segments' | 'age'
  /** Drawn as a mesh a particle (`ParticleBirth.mesh`), tumbling or along its velocity. */
  mesh: 'none' | 'tumble' | 'velocity'
}

/** The step's modules of `spawn`. */
export const stepModules = (spawn: ResolvedSpawn): StepModules => ({
  shape: spawn.shape?.kind ?? 'point',
  drag: (spawn.drag ?? 0) > 0 || !!spawn.wind,
  curlNoise: !!spawn.curlNoise,
  attractor: !!spawn.attractor,
  vortex: !!spawn.vortex,
  speedCurve: !!spawn.speedOverLife,
  killVolume: !!spawn.killVolume,
  collision: !!spawn.collision,
})

/** The draw's modules of `spawn`. */
export function drawModules(spawn: ResolvedSpawn): DrawModules {
  const turns = rangeOf(spawn.spin ?? 0).some(Boolean),
    // A ribbon draws in a mesh's place; a mesh takes no picture.
    mesh = spawn.ribbon ? undefined : spawn.mesh,
    book = mesh ? undefined : spawn.flipbook
  return {
    colorCurve: !!spawn.colorOverLife,
    sizeCurve: !!spawn.sizeOverLife,
    spin: !turns ? 'none' : spawn.spinOverLife ? 'curve' : 'rate',
    align: spawn.align === 'velocity',
    flipbook: book ? (book.mode ?? 'life') : 'none',
    // A ribbon spans its picture whole: no frame of it blends into another.
    frameBlend: !!book?.blend && !spawn.ribbon,
    sorted: (spawn.sort ?? 'none') !== 'none' || !!spawn.ribbon,
    ribbon: spawn.ribbon ? (spawn.ribbon.uv ?? 'segments') : 'none',
    mesh: mesh ? (mesh.facing ?? 'tumble') : 'none',
  }
}

/** One name a set of modules, the key its program is compiled and shared under. */
export const moduleKey = (modules: StepModules | DrawModules) =>
  Object.entries(modules)
    .filter(([, on]) => on && on !== 'none')
    .map(([name, on]) => (on === true ? name : `${name}:${on}`))
    .join(' ')
