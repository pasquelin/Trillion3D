// The bounds of an emitter's numbers: the one table its checks refuse by (`./particleChecks.ts`,
// `./emitter.ts`) and its schema publishes (`../../llm/particleEmitterSchema.ts`) — a size, a life, a
// radius above 0; a rate, a time, a drag 0 or more; the few with a top.

/** A number's floor: above 0, or 0 or more. */
export type ParticleFloor = 'above' | 'least'

/** Each bounded number's floor, by its path in the spec: a range's and a vector's, each number's. */
export const PARTICLE_FLOORS = {
  rate: 'least',
  spread: 'least',
  timeScale: 'least',
  warmup: 'least',
  lifetime: 'above',
  size: 'above',
  softness: 'above',
  aspect: 'above',
  stretch: 'least',
  drag: 'least',
  'shape.radius': 'above',
  'shape.height': 'above',
  'shape.size': 'least',
  'shape.innerRadius': 'least',
  'wind.resistance': 'least',
  'curlNoise.frequency': 'above',
  'attractor.radius': 'least',
  'attractor.falloff': 'least',
  'attractor.killRadius': 'least',
  'killVolume.size': 'above',
  'killVolume.radius': 'above',
  'cull.distance': 'above',
  'cull.radius': 'above',
  'cull.outsideView': 'least',
  'collision.restitution': 'least',
  'collision.friction': 'least',
  'collision.radiusScale': 'least',
  'collision.depthBounds': 'above',
  'flipbook.rate': 'least',
  'curve.at': 'least',
  qualityShare: 'least',
} as const satisfies Record<string, ParticleFloor>

/** The top of the few numbers that have one: a cone's half angle, a friction, a curve key's share
 *  of the life. */
export const PARTICLE_TOPS = { spread: Math.PI, 'collision.friction': 1, 'curve.at': 1 } as const

/** Whether `value`, when given, is a finite number on its side of the floor of `path`. */
export const floored = (value: unknown, path: keyof typeof PARTICLE_FLOORS) =>
  value === undefined ||
  (Number.isFinite(value) &&
    (PARTICLE_FLOORS[path] === 'above' ? (value as number) > 0 : (value as number) >= 0))
