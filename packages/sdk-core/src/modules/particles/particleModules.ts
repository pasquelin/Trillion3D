/**
 * The modules of a particle emitter (`ParticleEmitterSpec`), the stack of an effect's emitter as
 * fields: where a particle is born (`shape`), what it is born with (`ParticleBirth`), how it changes
 * over its life (`ParticleOverLife`), the forces on it (`ParticleForces`), what ends it
 * (`killVolume`). A module left out costs no shader work: the GPU programs are compiled for
 * the set of modules an emitter uses, and emitters of the same set share them. Every field can be
 * changed while the emitter lives (`ParticleHandle.update`): what a particle is born with, from the
 * next particle on; the rest, at once. Lengths are metres, times seconds, angles radians, colours
 * linear RGB and opacity.
 */

import type { HostImage } from '../../contracts/hostImage.ts'

/** A vector of three numbers: a place, a direction, a size or a velocity. */
export type ParticleVector = readonly [number, number, number]
/** Linear red, green and blue, then the opacity. */
export type ParticleColor = readonly [number, number, number, number]
/** A number, or the `[min, max]` range one is drawn from, uniformly. */
export type ParticleRange = number | readonly [number, number]

/** What every shape shares. */
interface ShapeBase {
  /** Where the shape's centre lies from the emitter, in the emitter's frame. @defaultValue [0, 0, 0] */
  offset?: ParticleVector
}
/** Born at the emitter's place. */
export interface ParticlePointShape extends ShapeBase {
  /** The shape's kind: a point at the offset. */
  kind: 'point'
}
/** Born inside a box, or on its faces. */
export interface ParticleBoxShape extends ShapeBase {
  /** The shape's kind: a box. */
  kind: 'box'
  /** Its full size along the emitter's axes. @defaultValue [1, 1, 1] */
  size?: ParticleVector
  /** Born on its six faces, each by its area, instead of inside. @defaultValue false */
  surface?: boolean
}
/** Born inside a sphere, or on it. */
export interface ParticleSphereShape extends ShapeBase {
  /** The shape's kind: a sphere. */
  kind: 'sphere'
  /** Its radius in metres. @defaultValue 1 */
  radius?: number
  /** Born on the sphere instead of inside. @defaultValue false */
  surface?: boolean
}
/** Born inside an upright cylinder about the emitter's up axis, or on its side. */
export interface ParticleCylinderShape extends ShapeBase {
  /** The shape's kind: a cylinder. */
  kind: 'cylinder'
  /** Its radius in metres. @defaultValue 1 */
  radius?: number
  /** Its full height, centred on the offset. @defaultValue 1 */
  height?: number
  /** Born on its curved side instead of inside. @defaultValue false */
  surface?: boolean
}
/** Born on a disc across the emitter's up axis, or on a ring of it. */
export interface ParticleDiscShape extends ShapeBase {
  /** The shape's kind: a disc. */
  kind: 'disc'
  /** Its outer radius in metres. @defaultValue 1 */
  radius?: number
  /** The hole's radius: born between it and `radius`, by area; equal to it, on the circle alone.
   *  @defaultValue 0 */
  innerRadius?: number
}
/** Born on a mesh's surface, each triangle by its area. */
export interface ParticleMeshShape extends ShapeBase {
  /** The shape's kind: a mesh. */
  kind: 'mesh'
  /** Its vertices, three numbers each, in the emitter's frame. */
  positions: ArrayLike<number>
  /** Three vertex numbers a triangle; absent, every three vertices make one. */
  indices?: ArrayLike<number>
}
/** Where a particle is born, in the emitter's frame (Niagara's Shape Location). */
export type ParticleShape =
  | ParticlePointShape
  | ParticleBoxShape
  | ParticleSphereShape
  | ParticleCylinderShape
  | ParticleDiscShape
  | ParticleMeshShape

/** A key of a curve over a particle's life: its value at `at`, the share of the life lived, 0 at
 *  birth and 1 at death; linear between keys, held before the first and after the last. */
export interface ParticleKey {
  /** The share of the life lived at which the key sits, from 0 at birth to 1 at death.
   *  @defaultValue 0 */
  at: number
  /** The curve's factor at that share, multiplying what the particle was born with.
   *  @defaultValue 1 */
  value: number
}
/** A key of the colour curve (`ParticleKey`). */
export interface ParticleColorKey {
  /** The share of the life lived at which the key sits, from 0 at birth to 1 at death.
   *  @defaultValue 0 */
  at: number
  /** The colour and opacity at that share, multiplying the particle's own.
   *  @defaultValue [1, 1, 1, 1] */
  color: ParticleColor
}

/** A sprite's picture cut into a grid of frames, played over a particle's life (Niagara's sprite
 *  renderer's `SubImageSize` and its SubUV Animation module): the picture's colour multiplies the
 *  particle's, its opacity takes the round disc's place. */
export interface ParticleFlipbook {
  /** The picture, as the page decoded it (`createImageBitmap(blob, { premultiplyAlpha: 'none',
   *  colorSpaceConversion: 'none' })`): sRGB colours, a straight opacity. Pools of one picture
   *  share its texture. */
  image: HostImage
  /** Frames across and down the picture, read row after row from the top left (Niagara's
   *  `SubImageSize`). @defaultValue [1, 1] */
  grid?: readonly [number, number]
  /** Frames it plays, from the first; every frame of the grid when left out. */
  frames?: number
  /** How a particle's frame goes: once round its frames over its life (`'life'`, Niagara's
   *  Linear), `rate` frames a second, round and round (`'rate'`, Infinite Cycles), or one frame drawn
   *  at its birth (`'random'`, Random). @defaultValue "life" */
  mode?: 'life' | 'rate' | 'random'
  /** Frames a second, in `'rate'` mode. @defaultValue 30 */
  rate?: number
  /** The frame a particle starts at, drawn from the range at its birth (Niagara's start frame
   *  offset); not read in `'random'` mode. @defaultValue 0 */
  startFrame?: ParticleRange
  /** Blends each frame into the next by the time between them (Niagara's linear sub-image
   *  blend): smooth smoke from few frames. @defaultValue false */
  blend?: boolean
}

/** A pool drawn as one ribbon (Niagara's ribbon renderer, facing the screen): a band through its live
 *  particles from the oldest to the newest, its half width each one's size, its colour theirs, soft
 *  across; a flipbook's picture spans it whole, along it and across. */
export interface ParticleRibbon {
  /** How the picture runs along it: stretched once over its particles, the newest at the start
   *  (`'segments'`, Niagara's uniform scale by segment), or each particle at its share of its life
   *  (`'age'`, its UVs offset by age): the picture flows with the particles. @defaultValue "segments" */
  uv?: 'segments' | 'age'
}

/** A pool drawn as a mesh a particle (Niagara's mesh renderer): its triangles scaled by the
 *  particle's size — its height by its aspect —, turned, in the particle's colour; the faces turned
 *  away from the view not drawn, nor a picture. */
export interface ParticleMeshDraw {
  /** Its vertices, three numbers each, metres at a size of 1. */
  positions: ArrayLike<number>
  /** Three vertex numbers a triangle, counterclockwise seen from outside; absent, every three
   *  vertices make one. */
  indices?: ArrayLike<number>
  /** How it turns: by its rotation and spin about an axis drawn at its birth (`'tumble'`), or its
   *  x axis along its velocity, turning about it by them (`'velocity'`, Niagara's velocity facing).
   *  @defaultValue "tumble" */
  facing?: 'tumble' | 'velocity'
}

/** What a particle is born with besides its motion's direction and speed. */
export interface ParticleBirth {
  /** Where it is born; the emitter's place by default. */
  shape?: ParticleShape
  /** Half width of its sprite, drawn from the range. @defaultValue 0.1 */
  size?: ParticleRange
  /** Half height over half width. @defaultValue 1 */
  aspect?: number
  /** Its turn on the screen at birth, clockwise, drawn from the range. @defaultValue 0 */
  rotation?: ParticleRange
  /** Radians a second it turns by, drawn from the range. @defaultValue 0 */
  spin?: ParticleRange
  /** How its sprite faces: across the view, upright on the screen (`'camera'`), or along its
   *  velocity as the view sees it (`'velocity'`, Niagara's velocity-aligned sprite): rain, sparks,
   *  tracers. @defaultValue "camera" */
  align?: 'camera' | 'velocity'
  /** Seconds of its travel a velocity-aligned sprite's length takes beside its size: a streak as
   *  long as the way it goes across the view in that time (a stretched billboard). @defaultValue 0 */
  stretch?: number
  /** Its sprite's picture, a grid of frames it plays (`ParticleFlipbook`); none, a round disc. Read
   *  when the emitter is made and at each `update`: written into after, with no `update`, it
   *  changes nothing. */
  flipbook?: ParticleFlipbook
  /** The order its pool's particles are drawn in, each image (Niagara's sort mode): as they lie in
   *  the pool (`'none'`), or the farthest first along the view (`'viewDepth'`) or from the eye
   *  (`'viewDistance'`) — smoke that covers itself as it should. @defaultValue "none" */
  sort?: 'none' | 'viewDepth' | 'viewDistance'
  /** Overrides the pools' order by distance, as a local fog volume's (Unreal's translucency sort
   *  priority): a pool of a lower priority is drawn behind one of a higher, whatever their places —
   *  smoke of 0 under fire of 1, wherever each stands. @defaultValue 0 */
  sortPriority?: number
  /** Its place among the pools of one effect — those of one place and one sort priority, which the
   *  distance cannot order —, the lower drawn first, behind (Niagara's renderer Sort Order Hint):
   *  smoke of 0 behind the fire of 1 it rises from. @defaultValue 0 */
  sortOrderHint?: number
  /** Its emitter's rank in its effect, among the pools of one effect and one hint, the lower drawn
   *  first (Niagara draws a system's emitters in the order the system lists them): a pool made
   *  again, or added while the effect plays, takes its place by it, whatever order the pools were
   *  made in — those of one rank in that order. @defaultValue 0 */
  emitterOrder?: number
  /** Drawn as one ribbon through its live particles in birth order instead of sprites
   *  (`ParticleRibbon`): a trail, a streamer, a bolt; none, sprites. */
  ribbon?: ParticleRibbon
  /** Drawn as a mesh a particle instead of a sprite (`ParticleMeshDraw`): debris, shards, leaves;
   *  a ribbon draws in its place. */
  mesh?: ParticleMeshDraw
  /** Its colour at birth: one, or two it is drawn between. @defaultValue [1, 0.8, 0.5, 1] */
  color?: ParticleColor | readonly [ParticleColor, ParticleColor]
  /** Metres a second along the shape's outward direction where it is born — from the centre for a
   *  box, a sphere or a disc, from the axis for a cylinder, the face's normal for a mesh —, drawn
   *  from the range, added to the cone's. @defaultValue 0 */
  normalSpeed?: ParticleRange
  /** Share of the emitter's own velocity a particle is born with. @defaultValue 0 */
  inheritVelocity?: number
}

/** How a particle changes over its life, each curve a factor of what it was born with. */
export interface ParticleOverLife {
  /** Its colour and opacity multiplied, key by key; `fade` alone, without it. */
  colorOverLife?: readonly ParticleColorKey[]
  /** Its size multiplied. */
  sizeOverLife?: readonly ParticleKey[]
  /** Its spin multiplied. */
  spinOverLife?: readonly ParticleKey[]
  /** Its motion multiplied: 0 holds it where it is, 2 moves it twice as far. */
  speedOverLife?: readonly ParticleKey[]
}

/** Air moving the particles, pulling their velocity toward its own. */
export interface ParticleWind {
  /** The air's velocity, in the world. @defaultValue [1, 0, 0] */
  velocity?: ParticleVector
  /** How fast a particle takes it: the share of the difference closed a second, as `drag`.
   *  @defaultValue 1 */
  resistance?: number
}
/** A swirling field: the curl of a noise, which moves particles in eddies without gathering them. */
export interface ParticleCurlNoise {
  /** Metres per second squared at its strongest. @defaultValue 1 */
  strength?: number
  /** Eddies a metre: their size is its inverse. @defaultValue 1 */
  frequency?: number
  /** Metres a second the field drifts by, in the world. @defaultValue [0, 0, 0] */
  pan?: ParticleVector
  /** Which field: another seed, other eddies. @defaultValue 0 */
  seed?: number
}
/** A point particles fall toward. */
export interface ParticleAttractor {
  /** Its place from the emitter, in the emitter's frame. @defaultValue [0, 0, 0] */
  position?: ParticleVector
  /** Metres per second squared toward it; below 0, away. @defaultValue 1 */
  strength?: number
  /** Beyond it, no pull; 0 pulls at any distance. @defaultValue 0 */
  radius?: number
  /** The pull's fall to the radius: `(1 − distance / radius)` to this power. @defaultValue 0 */
  falloff?: number
  /** A particle nearer than this dies. @defaultValue 0 */
  killRadius?: number
}
/** A whirl: particles turn about an axis. */
export interface ParticleVortex {
  /** The axis, in the emitter's frame. @defaultValue [0, 1, 0] */
  axis?: ParticleVector
  /** A point of the axis from the emitter, in the emitter's frame. @defaultValue [0, 0, 0] */
  center?: ParticleVector
  /** Radians a second about the axis, counterclockwise looking down it. @defaultValue 1 */
  speed?: number
  /** Metres per second squared toward the axis. @defaultValue 0 */
  pull?: number
}
/** The forces on a live particle, besides its `acceleration`. */
export interface ParticleForces {
  /** The share of its velocity a particle loses a second, exactly integrated. @defaultValue 0 */
  drag?: number
  /** Air pulling the particles' velocity toward its own (`ParticleWind`); none by default. Read
   *  when the emitter is made and at each `update`: written into after, with no `update`, it
   *  changes nothing. */
  wind?: ParticleWind
  /** A swirling field moving the particles in eddies (`ParticleCurlNoise`); none by default. Read
   *  when the emitter is made and at each `update`: written into after, with no `update`, it
   *  changes nothing. */
  curlNoise?: ParticleCurlNoise
  /** A point the particles are pulled toward, or pushed from; none by default. */
  attractor?: ParticleAttractor
  /** A whirl turning the particles about an axis; none by default. */
  vortex?: ParticleVortex
}

/** A volume a particle dies in. */
export interface ParticleKillVolume {
  /** The volume's shape: a box or a sphere. @defaultValue "box" */
  kind?: 'box' | 'sphere'
  /** Its centre from the emitter, in the emitter's frame. @defaultValue [0, 0, 0] */
  center?: ParticleVector
  /** A box's full size along the emitter's axes. @defaultValue [1, 1, 1] */
  size?: ParticleVector
  /** A sphere's radius. @defaultValue 1 */
  radius?: number
  /** Dies outside it instead. @defaultValue false */
  invert?: boolean
}

/** How a particle collides with the scene the image shows, its depth (Unreal's GPU particles' depth
 *  buffer collision): only where the view sees the surface, a sphere of its radius against the plane
 *  the depth draws there. */
export interface ParticleCollision {
  /** What a particle that meets the surface does: bounces off it, stops on it, or dies.
   *  @defaultValue "bounce" */
  response?: 'bounce' | 'stop' | 'kill'
  /** The share of its speed across the surface it bounces back with (Unreal's Resilience).
   *  @defaultValue 0.5 */
  restitution?: number
  /** The share of its speed along the surface a bounce takes away, 0 to 1. @defaultValue 0 */
  friction?: number
  /** Its collision radius over the half width it was born with (Unreal's RadiusScale).
   *  @defaultValue 1 */
  radiusScale?: number
  /** Metres added to its collision radius (Unreal's RadiusBias). @defaultValue 0 */
  radiusBias?: number
  /** Metres before or behind the surface along the view a particle collides within, and the most
   *  two neighbouring depths may differ by for a plane: a silhouette's edge is none (Unreal's
   *  `CollisionDepthBounds`, 500 cm). @defaultValue 5 */
  depthBounds?: number
}

/** When an effect is culled, as Niagara's scalability culls a system: past its `distance` from the
 *  eye, or its sphere of `radius` out of the view for `outsideView` seconds; until it passes again it
 *  reacts as `reaction` says. */
export interface ParticleCulling {
  /** Metres from the eye past which it is culled (Niagara's `MaxDistance`); none, never. */
  distance?: number
  /** Metres about the emitter its particles stay within (Niagara's fixed bounds), the sphere the
   *  view is tested against; none, never culled by the view. */
  radius?: number
  /** Seconds of the world its sphere stays out of the view before it is culled (Niagara's
   *  `MaxTimeOutsideViewFrustum`). @defaultValue 1 */
  outsideView?: number
  /** What a culled effect does: `'asleepAndClear'` clears its particles and spawns nothing, started
   *  again, warm-up included, once it passes (Niagara's Asleep and Clear); `'asleep'` spawns nothing,
   *  its particles living out (Asleep); `'pause'` holds it as it stands, drawn (Pause).
   *  @defaultValue "asleepAndClear" */
  reaction?: 'asleepAndClear' | 'asleep' | 'pause'
}

/** The share of an emitter's rate and bursts spawned at each level of the world's effects quality
 *  (`world.quality`, its `effects` group), as Niagara's emitter scalability scales its spawn count
 *  by quality level: 0.25 spawns a quarter of the rate, 0 none; a burst its floor, one at least. A
 *  finite number of 0 or more, else the pool is refused at its next image (`PARTICLE_QUALITY`). */
export interface ParticleQualityShare {
  /** The share spawned at the `smooth` quality level, 0 or more. @defaultValue 1 */
  smooth?: number
  /** The share spawned at the `balanced` quality level, 0 or more. @defaultValue 1 */
  balanced?: number
  /** The share spawned at the `fine` quality level, 0 or more. @defaultValue 1 */
  fine?: number
  /** The share spawned at the `max` quality level, 0 or more. @defaultValue 1 */
  max?: number
  /** The share spawned at the `cinematic` quality level, 0 or more. @defaultValue 1 */
  cinematic?: number
}
