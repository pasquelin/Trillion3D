/**
 * The spawn a pool holds (`ParticlePool.spawn`), one shape whatever the page wrote: one literal
 * names every key of the spawn in one order, a key the page left out `undefined`, and the records
 * an image reads of it — the culling, the wind, the curl noise, the flipbook — are one shape each:
 * the renderer reads them at every image, every pool (docs/engine/rules-across-files.md, "No
 * garbage in a frame"). The type checker holds every literal whole (`satisfies`): an option added
 * to the spawn cannot be left out of it.
 * Those records are copied, and so is every array of them and every array an image reads — the
 * acceleration, the fade —: the spawn is read when the pool is made and at each `update`, never
 * from a record or an array the page writes into after. The rest an image never reads: what the
 * GPU's words take of it is written at `update` (`ParticlePool.revision`).
 */
import { GRAVITY_PRESETS } from '../../physics/engine.ts'
import type { ParticleSpawn } from './emitter.ts'
import type {
  ParticleColor,
  ParticleCulling,
  ParticleCurlNoise,
  ParticleFlipbook,
  ParticleQualityShare,
  ParticleRange,
  ParticleVector,
  ParticleWind,
} from './particleModules.ts'

/** A vector's, a colour's, a pair's numbers in an array of their own, none where it has none; a
 *  range's where it is a pair. */
const vectorOf = (v: ParticleVector | undefined) => v && ([v[0], v[1], v[2]] as const),
  colorOf = (c: ParticleColor | undefined) => c && ([c[0], c[1], c[2], c[3]] as const),
  pairOf = (p: readonly [number, number] | undefined) => p && ([p[0], p[1]] as const),
  rangeOf = (r: ParticleRange | undefined) => (typeof r === 'object' ? pairOf(r) : r)
/** The Earth's gravity, the acceleration of a spawn that names none. */
const EARTH = [0, -GRAVITY_PRESETS.earth, 0] as const

/** `cull` as one shape. */
const cullOf = (cull: ParticleCulling) =>
  ({
    distance: cull.distance,
    radius: cull.radius,
    outsideView: cull.outsideView,
    reaction: cull.reaction,
  }) satisfies Record<keyof ParticleCulling, unknown>

/** `wind` as one shape. */
const windOf = (wind: ParticleWind) =>
  ({
    velocity: vectorOf(wind.velocity),
    resistance: wind.resistance,
  }) satisfies Record<keyof ParticleWind, unknown>

/** `noise` as one shape. */
const noiseOf = (noise: ParticleCurlNoise) =>
  ({
    strength: noise.strength,
    frequency: noise.frequency,
    pan: vectorOf(noise.pan),
    seed: noise.seed,
  }) satisfies Record<keyof ParticleCurlNoise, unknown>

/** `book` as one shape, its picture the page's. */
const bookOf = (book: ParticleFlipbook) =>
  ({
    image: book.image,
    grid: pairOf(book.grid),
    frames: book.frames,
    mode: book.mode,
    rate: book.rate,
    startFrame: rangeOf(book.startFrame),
    blend: book.blend,
  }) satisfies Record<keyof ParticleFlipbook, unknown>

/** `shares` copied as the page wrote them, its keys checked at the image (`qualityShare.ts`); any
 *  other value as it is, refused there. */
const sharesOf = (shares: ParticleQualityShare | undefined) =>
  typeof shares === 'object' && shares !== null ? { ...shares } : shares

/** `spec`'s spawn as the pool holds it, frozen: its own values, but its acceleration, its blend and
 *  its pass resolved, its `softness` and its longest life `most` given, no place — the pool's own
 *  (`ParticlePool.place`). */
export function spawnRecord(spec: ParticleSpawn, softness: number, most: number) {
  return Object.freeze({
    shape: spec.shape,
    size: spec.size,
    aspect: spec.aspect,
    rotation: spec.rotation,
    spin: spec.spin,
    align: spec.align,
    stretch: spec.stretch,
    flipbook: spec.flipbook && bookOf(spec.flipbook),
    sort: spec.sort,
    sortPriority: spec.sortPriority,
    sortOrderHint: spec.sortOrderHint,
    emitterOrder: spec.emitterOrder,
    ribbon: spec.ribbon,
    mesh: spec.mesh,
    color: spec.color,
    normalSpeed: spec.normalSpeed,
    inheritVelocity: spec.inheritVelocity,
    colorOverLife: spec.colorOverLife,
    sizeOverLife: spec.sizeOverLife,
    spinOverLife: spec.spinOverLife,
    speedOverLife: spec.speedOverLife,
    drag: spec.drag,
    wind: spec.wind && windOf(spec.wind),
    curlNoise: spec.curlNoise && noiseOf(spec.curlNoise),
    attractor: spec.attractor,
    vortex: spec.vortex,
    rate: spec.rate,
    lifetime: spec.lifetime,
    speed: spec.speed,
    direction: spec.direction,
    spread: spec.spread,
    active: spec.active,
    origin: undefined,
    orientation: undefined,
    acceleration: vectorOf(spec.acceleration) ?? EARTH,
    blend: spec.blend ?? 'additive',
    fade: colorOf(spec.fade),
    softness,
    translucencyPass: spec.translucencyPass ?? 'afterDepthOfField',
    killVolume: spec.killVolume,
    cull: spec.cull && cullOf(spec.cull),
    qualityShare: sharesOf(spec.qualityShare),
    collision: spec.collision,
    paused: spec.paused,
    timeScale: spec.timeScale,
    warmup: spec.warmup,
    lifetimeMost: most,
  } satisfies Record<keyof ParticleSpawn | 'lifetimeMost', unknown>)
}
