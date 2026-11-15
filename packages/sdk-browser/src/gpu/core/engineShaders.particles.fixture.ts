// Every particle program the engine can compile, by name: the step of each shape and of each force
// alone — the collision with the scene's depth among them —, of every module at once, with and without subgroups; `bound`; an arena's `plan`; `reframe`; the draw of each
// look — a flipbook's of each mode among them —, cut at a view's plane or not. The shader checks read them all (`engineShaders.fixture.ts`).
import { stepWgsl } from '../../modules/particles/gpu/stepWgsl.ts'
import { boundWgsl } from '../../modules/particles/gpu/boundWgsl.ts'
import { planWgsl } from '../../modules/particles/gpu/planWgsl.ts'
import { particleDrawShader } from '../../modules/particles/gpu/particlesWgsl.ts'
import { reframeWgsl } from '../../modules/particles/gpu/reframeWgsl.ts'
import { depthSortWgsl } from '../../modules/particles/gpu/depthSortWgsl.ts'
import type { DrawModules, StepModules } from '../../modules/particles/gpu/moduleSet.ts'
import type { ShapeKind } from '../../modules/particles/gpu/spawnWgsl.ts'

const SHAPES: ShapeKind[] = ['point', 'box', 'sphere', 'cylinder', 'disc', 'mesh']
const NONE: StepModules = {
  shape: 'point',
  drag: false,
  curlNoise: false,
  attractor: false,
  vortex: false,
  speedCurve: false,
  killVolume: false,
  collision: false,
}
const FORCES = [
  'drag',
  'curlNoise',
  'attractor',
  'vortex',
  'speedCurve',
  'killVolume',
  'collision',
] as const
const EVERY: StepModules = { ...NONE, ...Object.fromEntries(FORCES.map((f) => [f, true])) }
const EVERY_LOOK: DrawModules = {
  colorCurve: true,
  sizeCurve: true,
  spin: 'curve',
  align: true,
  flipbook: 'life',
  frameBlend: true,
  sorted: true,
  ribbon: 'none',
  mesh: 'none',
}
/** The draw's modules of an emitter none of whose looks change over its life. */
export const PLAIN_LOOK: DrawModules = {
  colorCurve: false,
  sizeCurve: false,
  spin: 'none',
  align: false,
  flipbook: 'none',
  frameBlend: false,
  sorted: false,
  ribbon: 'none',
  mesh: 'none',
}

export const PARTICLE_SHADERS: Record<string, string> = {
  ...Object.fromEntries(
    SHAPES.map((shape) => [`PARTICLE_STEP_${shape}`, stepWgsl(false, { ...NONE, shape })]),
  ),
  ...Object.fromEntries(
    FORCES.map((force) => [`PARTICLE_STEP_${force}`, stepWgsl(false, { ...NONE, [force]: true })]),
  ),
  PARTICLE_STEP_EVERY: stepWgsl(false, { ...EVERY, shape: 'mesh' }),
  PARTICLE_STEP_SUBGROUPS: stepWgsl(true, EVERY),
  PARTICLE_BOUND: boundWgsl(false),
  PARTICLE_BOUND_SUBGROUPS: boundWgsl(true),
  PARTICLE_PLAN: planWgsl(),
  PARTICLE_REFRAME: reframeWgsl(),
  PARTICLE_DRAW: particleDrawShader(PLAIN_LOOK),
  PARTICLE_DRAW_RATE: particleDrawShader({ ...PLAIN_LOOK, spin: 'rate' }),
  PARTICLE_DRAW_ALIGNED: particleDrawShader({ ...PLAIN_LOOK, align: true }),
  PARTICLE_DRAW_CURVES: particleDrawShader(EVERY_LOOK),
  PARTICLE_DRAW_SORTED: particleDrawShader({ ...PLAIN_LOOK, sorted: true }),
  PARTICLE_DRAW_RIBBON: particleDrawShader({ ...PLAIN_LOOK, sorted: true, ribbon: 'segments' }),
  PARTICLE_DRAW_RIBBON_PICTURE: particleDrawShader(
    { ...EVERY_LOOK, frameBlend: false, ribbon: 'age' },
    'distance',
  ),
  PARTICLE_ORDER_BIRTH: depthSortWgsl('birth'),
  PARTICLE_DRAW_MESH: particleDrawShader({ ...PLAIN_LOOK, mesh: 'tumble' }),
  PARTICLE_DRAW_MESH_VELOCITY: particleDrawShader(
    { ...EVERY_LOOK, flipbook: 'none', frameBlend: false, mesh: 'velocity' },
    'pixel',
  ),
  PARTICLE_SORT_DEPTH: depthSortWgsl('viewDepth'),
  PARTICLE_SORT_DISTANCE: depthSortWgsl('viewDistance'),
  PARTICLE_DRAW_FLIPBOOK_RATE: particleDrawShader({ ...PLAIN_LOOK, flipbook: 'rate' }),
  PARTICLE_DRAW_FLIPBOOK_RANDOM: particleDrawShader({ ...PLAIN_LOOK, flipbook: 'random' }),
  PARTICLE_DRAW_FLIPBOOK_PIXEL: particleDrawShader(EVERY_LOOK, 'pixel'),
  PARTICLE_DRAW_CLIP: particleDrawShader(EVERY_LOOK, 'distance'),
  PARTICLE_DRAW_CLIP_PIXEL: particleDrawShader(PLAIN_LOOK, 'pixel'),
}
