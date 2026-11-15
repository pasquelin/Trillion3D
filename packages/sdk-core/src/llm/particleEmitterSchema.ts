/**
 * The schema of a particle emitter (`world.particles.add`, `ParticleEmitterSpec`): every field of
 * its pool, its spawn and its modules (`../modules/particles/particleModules.ts`), each with its kind, default,
 * bounds and meaning — the defaults the declarations' `@defaultValue` say, which its test holds them
 * to —, as `RAGDOLL_SCHEMA` publishes a ragdoll's.
 */
import { PARTICLE_BLENDS } from '../modules/particles/particles.ts'
import { translucencyPass } from '../world/constants/index.ts'
import {
  color,
  curve,
  flag,
  number,
  object,
  range,
  vector,
  type Fields,
} from './particleSchemaKit.ts'
import { LOOK } from './particleLookSchema.ts'
import { withUnits } from './schemaParts.ts'
import type { UnitTable } from './fieldUnits.ts'
import { PARTICLE_FLOORS as F, PARTICLE_TOPS } from '../modules/particles/particleBounds.ts'

const OFFSET = vector("Where the shape's centre lies from the emitter, in its frame.", [0, 0, 0])

const SHAPE = object(
  'Where a particle is born, in the emitter’s frame; the emitter’s place by default.',
  {
    kind: {
      type: 'string',
      enum: ['point', 'box', 'sphere', 'cylinder', 'disc', 'mesh'],
      description: 'The shape: a disc and a cylinder stand about the emitter’s up axis.',
    },
    offset: OFFSET,
    size: vector('box: its full size along the emitter’s axes.', [1, 1, 1], 3, F['shape.size']),
    radius: number('sphere, cylinder, disc: its radius, metres.', 1, F['shape.radius']),
    height: number('cylinder: its full height, metres.', 1, F['shape.height']),
    innerRadius: number(
      'disc: the hole’s radius — a ring —, from 0 to the radius.',
      0,
      F['shape.innerRadius'],
    ),
    surface: flag(
      'box, sphere, cylinder: born on its surface (a cylinder’s side) instead of inside.',
    ),
    positions: {
      type: 'array',
      items: { type: 'number', description: 'One coordinate.' },
      description: 'mesh: its vertices, three numbers each, in the emitter’s frame.',
    },
    indices: {
      type: 'array',
      items: { type: 'integer', minimum: 0, description: 'A vertex number.' },
      description: 'mesh: three vertex numbers a triangle; absent, every three vertices make one.',
    },
  },
  ['kind'],
)

const FORCES: Fields = {
  drag: number(
    'The share of its velocity a particle loses a second, exactly integrated.',
    0,
    F.drag,
  ),
  wind: object('Air whose velocity the particles take.', {
    velocity: vector("The air's velocity in the world, metres a second.", [1, 0, 0]),
    resistance: number('The share of the difference closed a second.', 1, F['wind.resistance']),
  }),
  curlNoise: object('A swirling field (the curl of a noise): eddies that never gather particles.', {
    strength: number('Metres per second squared, its scale.', 1),
    frequency: number('Eddies a metre: their size is its inverse.', 1, F['curlNoise.frequency']),
    pan: vector('Metres a second the field drifts by, in the world.', [0, 0, 0]),
    seed: { type: 'integer', default: 0, description: 'Which field: another seed, other eddies.' },
  }),
  attractor: object('A point particles fall toward.', {
    position: vector('Its place from the emitter, in its frame.', [0, 0, 0]),
    strength: number('Metres per second squared toward it; below 0, away.', 1),
    radius: number('Beyond it, no pull; 0 pulls at any distance.', 0, F['attractor.radius']),
    falloff: number(
      'The pull falls as (1 − distance / radius) to this power.',
      0,
      F['attractor.falloff'],
    ),
    killRadius: number('A particle nearer than this dies.', 0, F['attractor.killRadius']),
  }),
  vortex: object('A whirl about an axis.', {
    axis: vector('The axis, in the emitter’s frame.', [0, 1, 0]),
    center: vector('A point of the axis from the emitter, in its frame.', [0, 0, 0]),
    speed: number('Radians a second about the axis, counterclockwise looking down it.', 1),
    pull: number('Metres per second squared toward the axis.', 0),
  }),
  killVolume: object('A volume the particles die in.', {
    kind: {
      type: 'string',
      enum: ['box', 'sphere'],
      default: 'box',
      description: 'Its shape, a box or a sphere.',
    },
    center: vector('Its centre from the emitter, in its frame.', [0, 0, 0]),
    size: vector(
      'box: its full size along the emitter’s axes.',
      [1, 1, 1],
      3,
      F['killVolume.size'],
    ),
    radius: number('sphere: its radius.', 1, F['killVolume.radius']),
    invert: flag('Dies outside it instead.'),
  }),
  collision: object(
    'How the particles collide with the scene’s depth, where the view sees it (Unreal’s depth buffer collision); none, they pass through.',
    {
      response: {
        type: 'string',
        enum: ['bounce', 'stop', 'kill'],
        default: 'bounce',
        description: 'What a particle meeting the surface does: bounces off, stops on it, or dies.',
      },
      restitution: number(
        'The share of its speed across the surface it bounces back with.',
        0.5,
        F['collision.restitution'],
      ),
      friction: number(
        'The share of its speed along the surface a bounce takes away.',
        0,
        F['collision.friction'],
        PARTICLE_TOPS['collision.friction'],
      ),
      radiusScale: number(
        'Its collision radius over the half width it was born with.',
        1,
        F['collision.radiusScale'],
      ),
      radiusBias: number('Metres added to its collision radius.', 0),
      depthBounds: number(
        'Metres before or behind the surface along the view a particle collides within, and the most two neighbouring depths differ by for a plane.',
        5,
        F['collision.depthBounds'],
      ),
    },
  ),
  cull: object(
    'When the effect is culled (Niagara’s scalability): past a distance, or out of the view.',
    {
      distance: number(
        'Metres from the eye past which it is culled; none, never.',
        undefined,
        F['cull.distance'],
      ),
      radius: number(
        'Metres about the emitter its particles stay within, the sphere tested against the view; none, never culled by the view.',
        undefined,
        F['cull.radius'],
      ),
      outsideView: number(
        'Seconds of the world its sphere stays out of the view before it is culled.',
        1,
        F['cull.outsideView'],
      ),
      reaction: {
        type: 'string',
        enum: ['asleepAndClear', 'asleep', 'pause'],
        default: 'asleepAndClear',
        description:
          'asleepAndClear: cleared, nothing born, started again with its warm-up once it passes; asleep: nothing born, its particles living out; pause: held as it stands, drawn.',
      },
    },
  ),
  qualityShare: object(
    'The share of its rate and bursts spawned at each level of the world’s effects quality (Niagara’s spawn count scale by quality level); a burst spawns its floor, one at least.',
    Object.fromEntries(
      ['smooth', 'balanced', 'fine', 'max', 'cinematic'].map((level) => [
        level,
        number(
          `The share of its rate spawned at the ${level} level: 0 none, 1 all.`,
          1,
          F.qualityShare,
        ),
      ]),
    ),
  ),
}

/** Every field of `ParticleEmitterSpec`: the pool's, the spawn's, and each module's. */
const EMITTER = object(
  'A particle emitter and its pool: spawned, moved and drawn on the GPU; every field but the seed can be changed while it lives (`handle.update`), the pool’s keeping its live particles.',
  {
    capacity: {
      type: 'integer',
      minimum: 1,
      description:
        'Particles the pool holds; births past it overwrite the oldest; a change keeps the newest that fit. Required.',
    },
    emitPerFrame: {
      type: 'integer',
      minimum: 1,
      description: 'Births one image may take; as many as the pool holds by default.',
    },
    space: {
      type: 'string',
      enum: ['world', 'local'],
      default: 'world',
      description:
        'world: particles stay where born when the emitter moves; local: they move and turn with it. A switch leaves them where they stand.',
    },
    seed: {
      type: 'integer',
      default: 1,
      description:
        'The seed of the hash every newborn is drawn from: one seed and one clock give one effect.',
    },
    rate: number('Particles born a second.', 0, F.rate),
    active: flag('Whether the rate spawns; a burst spawns whatever it says.', true),
    paused: flag(
      'Whether its clock stands still: nothing born nor moving, its particles drawn as they stand; an advance still steps it.',
    ),
    timeScale: number(
      'Seconds of the effect a second of the world: 0.5 plays it at half speed, its births with it.',
      1,
      F.timeScale,
    ),
    warmup: number(
      'Seconds stepped at once when the emitter is made and at each restart, in steps of a fifteenth: formed from the first image.',
      0,
      F.warmup,
    ),
    lifetime: range('Seconds a particle lives.', 1, F.lifetime),
    speed: range('Metres a second at birth along the cone.', 1),
    direction: vector('The cone’s axis, in the emitter’s frame.', [0, 1, 0]),
    spread: number(
      'The cone’s half angle, radians: 0 a jet, π every direction.',
      0,
      F.spread,
      PARTICLE_TOPS.spread,
    ),
    origin: vector('The emitter’s place in the world, metres.', [0, 0, 0]),
    orientation: vector('The emitter’s turn, a unit quaternion x, y, z, w.', [0, 0, 0, 1], 4),
    acceleration: vector(
      'Metres per second squared on every live particle, in the world; gravity by default.',
    ),
    blend: {
      type: 'string',
      enum: PARTICLE_BLENDS,
      default: 'additive',
      description: 'additive: light in any order (fire); premultiplied: covers (smoke).',
    },
    fade: color(
      'What the colour is multiplied by at death, linearly from birth, without a colour curve.',
      [1, 1, 1, 1],
      'linear-rgb',
    ),
    softness: number(
      'Metres over which a particle fades before the surface behind it; its largest size by default.',
      undefined,
      F.softness,
    ),
    translucencyPass: {
      type: 'string',
      enum: Object.values(translucencyPass),
      default: 'afterDepthOfField',
      description: 'The pass of the image the particles are drawn in.',
    },
    shape: SHAPE,
    size: range('Half width of a sprite, metres.', 0.1, F.size),
    aspect: number('Half height over half width.', 1, F.aspect),
    rotation: range('Its turn on the screen at birth, radians, clockwise.', 0),
    spin: range('Radians a second it turns by.', 0),
    ...LOOK,
    color: {
      anyOf: [
        color('One colour.', [1, 0.8, 0.5, 1]),
        {
          type: 'array',
          minItems: 2,
          maxItems: 2,
          items: color('A colour.', [1, 1, 1, 1]),
          description: 'Two colours it is drawn between.',
        },
      ],
      default: [1, 0.8, 0.5, 1],
      description:
        'Its colour at birth, linear red, green, blue and opacity: one, or two it is drawn between.',
    },
    normalSpeed: range('Metres a second along the shape’s outward direction at the birthplace.', 0),
    inheritVelocity: number('The share of the emitter’s own velocity a newborn takes.', 0),
    colorOverLife: curve(
      'Its colour and opacity multiplied over its life.',
      color('The factor.', [1, 1, 1, 1], 'linear-rgb'),
    ),
    sizeOverLife: curve('Its size multiplied over its life.', number('The factor.', 1)),
    spinOverLife: curve('Its spin multiplied over its life.', number('The factor.', 1)),
    speedOverLife: curve(
      'Its motion multiplied over its life: 0 holds it, 2 moves it twice as far.',
      number('The factor.', 1),
    ),
    ...FORCES,
  },
  ['capacity'],
)

/** The unit each field of an emitter that counts in one is counted in (`withUnits`), as Unreal's
 *  `meta=(Units=…)`: a rate per second — births, frames, a share lost —, a frequency per metre and
 *  a factor count in none. */
const PARTICLE_UNITS: UnitTable = {
  shape: { radius: 'metres', height: 'metres' },
  warmup: 'seconds',
  lifetime: 'seconds',
  speed: 'metresPerSecond',
  spread: 'radians',
  origin: 'metres',
  acceleration: 'metresPerSecondSquared',
  softness: 'metres',
  size: 'metres',
  rotation: 'radians',
  spin: 'radiansPerSecond',
  stretch: 'seconds',
  mesh: { positions: 'metres' },
  normalSpeed: 'metresPerSecond',
  wind: { velocity: 'metresPerSecond' },
  curlNoise: { strength: 'metresPerSecondSquared', pan: 'metresPerSecond' },
  attractor: { strength: 'metresPerSecondSquared' },
  vortex: { speed: 'radiansPerSecond', pull: 'metresPerSecondSquared' },
  collision: { radiusBias: 'metres', depthBounds: 'metres' },
  cull: { distance: 'metres', radius: 'metres', outsideView: 'seconds' },
}

/** Every field of `ParticleEmitterSpec` (`EMITTER`), each number counted in a unit marked it
 *  (`PARTICLE_UNITS`). */
export const PARTICLE_EMITTER_SCHEMA = {
  ...EMITTER,
  /** The emitter's fields, each number carrying the unit `PARTICLE_UNITS` gives it. */
  properties: withUnits(EMITTER.properties, PARTICLE_UNITS),
}
