import { EngineError } from '../contracts/cache.ts'
import { currentKeys, renamed } from '../contracts/renamedNames.ts'

/**
 * COLLISION CHANNELS AND RESPONSES. A body is on one of 64 channels, and answers each channel in
 * one of three ways — `ignore`, `sense` or `stop`. Two bodies meet by what each answers to the
 * other's channel, the lesser of the two answers deciding: both `stop` and they collide; the lesser
 * a `sense` and they pass through each other and report it; either `ignore`s and they do not know
 * each other. A scene query is on a channel and answers channels of its own, and meets the bodies
 * by the same rule (`channelsMeet`).
 *
 * The first eight channels are the engine's own; six more are kept for it, and fifty are the
 * game's, to use as it pleases. A named PROFILE sets in one word the channel a body is on, whether
 * it takes part in the simulation and the queries, and its answer to every channel; the profiles
 * below are the engine's defaults.
 */
export const COLLISION_CHANNELS = [
  'scenery',
  'mover',
  'avatar',
  'sight',
  'camera',
  'prop',
  'vehicle',
  'breakable',
  ...Array.from({ length: 6 }, (_, i) => `reserved${i + 1}` as const),
  ...Array.from({ length: 50 }, (_, i) => `custom${i + 1}` as const),
] as const
/** A channel by name. */
export type CollisionChannel = (typeof COLLISION_CHANNELS)[number]
/** How many channels a body distinguishes. */
const CHANNEL_COUNT = COLLISION_CHANNELS.length
/** The number of each channel by name. */
const CHANNEL_NUMBERS: ReadonlyMap<unknown, number> = new Map(
  COLLISION_CHANNELS.map((name, index) => [name, index]),
)
/** The bit of each channel in a mask. */
const CHANNEL_BITS = Array.from({ length: CHANNEL_COUNT }, (_, i) => 1n << BigInt(i))
/** The bit of channel number `index` in a mask (bit `i` is channel `i`). */
const channelBit = (index: number) => CHANNEL_BITS[index]
/** The halves of a 64-bit mask, low word first: the two words the physics module takes it in. */
export const maskWords = (mask: bigint): [number, number] => [
  Number(mask & 0xffffffffn),
  Number(mask >> 32n),
]

/** What a body answers to a channel, from least to most: it does not know it, it passes through
 *  it and reports, it stops against it. */
export const RESPONSE = {
  /** The body does not know the channel. */
  ignore: 0,
  /** The body passes through it and reports it. */
  sense: 1,
  /** The body stops against it. */
  stop: 2,
} as const
/** The response of each code of `RESPONSE`. */
export const RESPONSE_NAMES = ['ignore', 'sense', 'stop'] as const
/** A response by name. */
export type CollisionResponse = keyof typeof RESPONSE

/** Which of a body's two natures are on: it takes part in the scene queries and overlaps
 *  (`queries`), in the simulation (`simulation`), in `both` or in neither (`off`). */
export type CollisionEnabled = 'off' | 'queries' | 'simulation' | 'both'

/** One profile: what its bodies are, and the responses that differ from `stop`. */
interface ProfileSpec {
  enabled: CollisionEnabled
  channel: CollisionChannel
  responses?: Partial<Record<CollisionChannel, CollisionResponse>>
}

/** The engine's own eight body channels, the first of `COLLISION_CHANNELS`. */
export const ENGINE_CHANNELS = COLLISION_CHANNELS.slice(0, 8)
/** Every body channel of the engine's own eight, set to `response`. */
const engineEight = (response: CollisionResponse) =>
  Object.fromEntries(ENGINE_CHANNELS.map((name) => [name, response])) as Partial<
    Record<CollisionChannel, CollisionResponse>
  >

/** The engine's collision profiles. Every channel not named answers `stop`. */
export const COLLISION_PROFILES = {
  /** A still body in no simulation and no query; sight and camera rays ignore it. */
  ghost: {
    enabled: 'off',
    channel: 'scenery',
    responses: { sight: 'ignore', camera: 'ignore' },
  },
  /** A still body that stops every channel, in the simulation and in the queries. */
  solid: { enabled: 'both', channel: 'scenery' },
  /** A still volume, in the queries alone, that senses every engine channel and stops none. */
  zone: {
    enabled: 'queries',
    channel: 'scenery',
    responses: engineEight('sense'),
  },
  /** A moving body that stops every channel, in the simulation and in the queries. */
  movingSolid: { enabled: 'both', channel: 'mover' },
  /** A moving volume, in the queries alone, that senses every engine channel and stops none. */
  movingZone: {
    enabled: 'queries',
    channel: 'mover',
    responses: engineEight('sense'),
  },
  /** A moving volume, in the queries alone, that avatars and vehicles walk through; it stops the
   *  rest. */
  walkThrough: {
    enabled: 'queries',
    channel: 'mover',
    responses: { avatar: 'ignore', vehicle: 'ignore' },
  },
  /** A moving volume, in the queries alone, that senses avatars and vehicles and ignores
   *  cameras. */
  avatarZone: {
    enabled: 'queries',
    channel: 'mover',
    responses: { avatar: 'sense', vehicle: 'sense', camera: 'ignore' },
  },
  /** An avatar's body, in the simulation and the queries, that sight rays pass through. */
  avatar: { enabled: 'both', channel: 'avatar', responses: { sight: 'ignore' } },
  /** An avatar's body in the queries alone that ignores the engine channels but the scenery,
   *  which stops it. */
  observer: {
    enabled: 'queries',
    channel: 'avatar',
    responses: { ...engineEight('ignore'), scenery: 'stop' },
  },
  /** The skin an avatar is drawn with, in the queries alone, ignoring avatars, vehicles and sight
   *  rays. */
  avatarSkin: {
    enabled: 'queries',
    channel: 'avatar',
    responses: { avatar: 'ignore', vehicle: 'ignore', sight: 'ignore' },
  },
  /** A loose object the simulation moves, in the queries too, that stops every channel. */
  prop: { enabled: 'both', channel: 'prop' },
  /** A body that breaks, in the simulation and the queries, that stops every channel. */
  breakable: { enabled: 'both', channel: 'breakable' },
  /** A still wall, in the simulation and the queries, that sight rays pass through. */
  clearWall: {
    enabled: 'both',
    channel: 'scenery',
    responses: { sight: 'ignore' },
  },
  /** A moving wall, in the simulation and the queries, that sight rays pass through. */
  movingClearWall: {
    enabled: 'both',
    channel: 'mover',
    responses: { sight: 'ignore' },
  },
  /** A moving trigger, in the queries alone, that senses the engine channels and ignores sight. */
  trigger: {
    enabled: 'queries',
    channel: 'mover',
    responses: { ...engineEight('sense'), sight: 'ignore' },
  },
  /** A ragdoll's part, in the simulation and the queries, ignoring avatars and sight rays. */
  ragdoll: {
    enabled: 'both',
    channel: 'prop',
    responses: { avatar: 'ignore', sight: 'ignore' },
  },
  /** A vehicle's body, in the simulation and the queries, that stops every channel. */
  vehicle: { enabled: 'both', channel: 'vehicle' },
  /** A moving volume of an interface, in the queries alone, that senses the engine channels and
   *  stops sight rays. */
  interface: {
    enabled: 'queries',
    channel: 'mover',
    responses: { ...engineEight('sense'), sight: 'stop' },
  },
} as const satisfies Record<string, ProfileSpec>
/** A profile by name. */
export type CollisionProfileName = keyof typeof COLLISION_PROFILES

/** A body's collision, as `obj.physics` takes it: a profile, then what differs from it. */
export interface CollisionOptions {
  /** A profile to start from; left out, by the body: `solid` when it is static, `prop` when it is
   *  dynamic, `movingSolid` when it is kinematic. */
  profile?: CollisionProfileName
  /** The channel the body is on: what the others answer to; left out, the profile's. */
  channel?: CollisionChannel | number
  /** What the body answers to channels, over the profile's; a channel is a name or its number. */
  responses?:
    Partial<Record<CollisionChannel, CollisionResponse>> | Record<number, CollisionResponse>
  /** Whether the body takes part in the simulation, in the queries, in both or in neither; left
   *  out, the profile's. */
  enabled?: CollisionEnabled
}

/** A body's collision settled: its channel, and which channels it stops and senses as bit masks
 *  (bit `i` is channel `i`). */
export interface ResolvedCollision {
  /** The channel, from 0. */ channel: number
  /** Bit `i` set: the body stops channel `i`. */ stop: bigint
  /** Bit `i` set: the body senses channel `i`. */ sense: bigint
  /** Takes part in the scene queries and overlaps. */ query: boolean
  /** Takes part in the simulation. */ physics: boolean
}

/** The number of a channel given by name or number; refuses what is neither. A channel named as it
 *  was before it was renamed is read under its new name. */
export function channelIndex(channel: CollisionChannel | number): number {
  const index =
    typeof channel === 'number'
      ? channel
      : (CHANNEL_NUMBERS.get(renamed('collisionChannel', channel)) ?? -1)
  if (!Number.isInteger(index) || index < 0 || index >= CHANNEL_COUNT)
    throw new EngineError(
      'COLLISION_CHANNEL',
      `Collision channel ${JSON.stringify(channel)} does not exist: one of ${CHANNEL_COUNT} channels, by name or from 0 to ${CHANNEL_COUNT - 1}.`,
      { channel },
    )
  return index
}

/** The bit mask of `channels`. */
const channelMask = (channels: readonly (CollisionChannel | number)[]) =>
  channels.reduce((mask, channel) => mask | channelBit(channelIndex(channel)), 0n)

/** The two words (`maskWords`) of the channels a query seeks, both 0 for no list. */
export const channelMaskWords = (channels?: readonly (CollisionChannel | number)[]) =>
  maskWords(channels ? channelMask(channels) : 0n)

/** The profile a body is made with when it names none (`CollisionOptions.profile`). */
export const defaultProfile = (
  type: 'static' | 'dynamic' | 'kinematic',
  sensor = false,
): CollisionProfileName => (sensor ? 'movingZone' : MOTION_PROFILES[type])

/** The profile of a body that is not a sensor, by its motion. */
export const MOTION_PROFILES = {
  static: 'solid',
  dynamic: 'prop',
  kinematic: 'movingSolid',
} as const satisfies Record<'static' | 'dynamic' | 'kinematic', CollisionProfileName>

/** What each `CollisionEnabled` name turns on of a body's two natures: the names a body's `enabled`
 *  takes, which the LLM kit publishes (`STRUCTURED_FIELDS_SCHEMA.body.collision`). */
export const COLLISION_ENABLED = {
  off: { query: false, physics: false },
  queries: { query: true, physics: false },
  simulation: { query: false, physics: true },
  both: { query: true, physics: true },
} as const satisfies Record<CollisionEnabled, { query: boolean; physics: boolean }>

/** What the `enabled` named `name` turns on, refused when it names none of the four. An `enabled`
 *  named as it was before it was renamed is read under its new name. */
function enabledOf(name: unknown): { query: boolean; physics: boolean } {
  const enabled = renamed('collisionEnabled', name) as CollisionEnabled
  if (!Object.hasOwn(COLLISION_ENABLED, enabled))
    throw new EngineError(
      'COLLISION_ENABLED',
      `Collision enabled ${JSON.stringify(name)} does not exist: ${Object.keys(COLLISION_ENABLED).join(', ')}.`,
      { enabled: name },
    )
  return COLLISION_ENABLED[enabled]
}

/** The masks of the channels a response table stops and senses. */
interface ResponseMasks {
  stop: bigint
  sense: bigint
}

/** The response named `name`, refused when it names none of the three — a word every object
 *  inherits (`toString`) is none. A response named as it was before it was renamed is read under
 *  its new name. */
function responseOf(name: unknown, channel: unknown): number {
  const response = renamed('collisionResponse', name)
  if (!Object.hasOwn(RESPONSE, response as PropertyKey))
    throw new EngineError(
      'COLLISION_RESPONSE',
      `Collision response ${JSON.stringify(name)} for channel ${JSON.stringify(channel)} does not exist: ${RESPONSE_NAMES.join(', ')}.`,
      { channel, response: name },
    )
  return RESPONSE[response as CollisionResponse]
}

/** The masks `masks` become when the responses of `table`, a record by channel name or number, are
 *  set over them: each channel it names takes the answer it gives. */
function overridden(table: CollisionOptions['responses'], masks: ResponseMasks): ResponseMasks {
  let { stop, sense } = masks
  for (const [channel, name] of Object.entries(table ?? {})) {
    const bit = channelBit(
      channelIndex(/^\d+$/.test(channel) ? Number(channel) : (channel as CollisionChannel)),
    )
    const response = responseOf(name, channel)
    stop = response === RESPONSE.stop ? stop | bit : stop & ~bit
    sense = response === RESPONSE.sense ? sense | bit : sense & ~bit
  }
  return { stop, sense }
}

/** The masks of each profile, made when first asked. */
const profileMasks = new Map<CollisionProfileName, ResponseMasks>()

/**
 * A body's collision settled from `options` and the `fallback` profile it starts from when it names
 * none: the profile's responses (every channel it does not name stopped), then `responses` over
 * them, the `channel` (else `fallbackChannel`, else the profile's) and the `enabled` switch over the
 * profile's. A field, a profile, a channel, a response or an `enabled` named as it was before it was
 * renamed is read under its new name.
 */
export function resolveCollision(
  options: CollisionOptions | undefined,
  fallback: CollisionProfileName,
  fallbackChannel?: CollisionOptions['channel'],
): ResolvedCollision {
  const given = options && currentKeys(options, 'collisionField')
  const name = renamed('collisionProfile', given?.profile ?? fallback)
  // A word every object inherits (`toString`, `__proto__`) is no profile, nor a key of its masks.
  if (!Object.hasOwn(COLLISION_PROFILES, name))
    throw new EngineError(
      'COLLISION_PROFILE',
      `Collision profile ${JSON.stringify(name)} does not exist: one of ${Object.keys(COLLISION_PROFILES).join(', ')}.`,
      { profile: name },
    )
  const profile: ProfileSpec = COLLISION_PROFILES[name]
  let own = profileMasks.get(name)
  if (!own)
    profileMasks.set(
      name,
      (own = overridden(profile.responses as CollisionOptions['responses'], {
        stop: (1n << BigInt(CHANNEL_COUNT)) - 1n,
        sense: 0n,
      })),
    )
  const { stop, sense } = overridden(given?.responses, own)
  const { query, physics } = enabledOf(given?.enabled ?? profile.enabled)
  return {
    channel: channelIndex(given?.channel ?? fallbackChannel ?? profile.channel),
    stop,
    sense,
    query,
    physics,
  }
}

/** The response `a` and `b` meet with: each answers to the other's channel, the lesser deciding. */
export function channelsMeet(a: ResolvedCollision, b: ResolvedCollision): CollisionResponse {
  const seen = (mine: ResolvedCollision, other: ResolvedCollision) => {
    const bit = channelBit(other.channel)
    return mine.stop & bit ? RESPONSE.stop : mine.sense & bit ? RESPONSE.sense : RESPONSE.ignore
  }
  const met = Math.min(seen(a, b), seen(b, a))
  return RESPONSE_NAMES[met]
}

/** The channel, then the two words of each of the masks of a collision: the five words a scene query holds its answers in. */
export const channelWords = (r: ResolvedCollision): readonly number[] => [
  r.channel,
  ...maskWords(r.stop),
  ...maskWords(r.sense),
]

/** What a collision's key holds before the motion class, made once for a collision (a body made with no options shares its). */
const keyStems = new WeakMap<ResolvedCollision, string>()

/** A key that two collisions share when they are one filter in the module (`FILTER`): same
 *  channel, same answers, same switches, same motion class. */
export function filterKey(r: ResolvedCollision, isStatic: boolean) {
  let stem = keyStems.get(r)
  if (stem === undefined)
    keyStems.set(
      r,
      (stem = `${r.channel}/${r.stop.toString(16)}/${r.sense.toString(16)}/${+r.query}${+r.physics}`),
    )
  return stem + +isStatic
}

/** What debris answers: it meets the scenery alone, every other channel ignored. */
const DEBRIS_RESPONSES: CollisionOptions['responses'] = Object.fromEntries(
  COLLISION_CHANNELS.map((name) => [name, name === 'scenery' ? 'stop' : 'ignore']),
) as Record<CollisionChannel, CollisionResponse>

/** The debris' options, one object. */
const DEBRIS_OPTIONS: CollisionOptions = { responses: DEBRIS_RESPONSES }
/** The collisions of the bodies that name none, by the profile they start from: shared, a body's collision being read, never written. */
const PLAIN_COLLISIONS = new Map<CollisionProfileName, ResolvedCollision>()
const DEBRIS_COLLISIONS = new Map<CollisionProfileName, ResolvedCollision>()

/**
 * The collision of a body made with `options`: the one it names (`collision`), else the debris'
 * (`decorative`), else its motion's profile (`defaultProfile`), a `sensor` being a trigger volume.
 * The last two are one collision for all the bodies that have them.
 */
export function bodyCollision(options: {
  type: 'static' | 'dynamic' | 'kinematic'
  sensor?: boolean
  decorative?: boolean
  collision?: CollisionOptions
}): ResolvedCollision {
  const fallback = defaultProfile(options.type, options.sensor)
  if (options.collision) return resolveCollision(options.collision, fallback)
  const held = options.decorative ? DEBRIS_COLLISIONS : PLAIN_COLLISIONS
  let collision = held.get(fallback)
  if (!collision)
    held.set(
      fallback,
      (collision = resolveCollision(options.decorative ? DEBRIS_OPTIONS : undefined, fallback)),
    )
  return collision
}
