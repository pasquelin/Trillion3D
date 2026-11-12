/**
 * The schema of a sequence (`animation.sequence`) and of a cine camera (`camera.cine`): every field
 * a page or the editor's Sequencer writes — a key, a channel, each kind of track and section, the
 * playback settings, the lens —, with its kind, default, bounds and meaning, the names and the
 * defaults read from the tables the runtime plays by (`../world/sequence/keys.ts`,
 * `../world/sequence/trackDefaults.ts`, `../world/camera/cine/lensFields.ts`), as `RAGDOLL_SCHEMA`
 * publishes a ragdoll's.
 */
import type { JsonSchemaProperty } from './types.ts'
import type { SettingUnit } from './fieldUnits.ts'
import {
  EXTRAPOLATIONS,
  KEY_INTERPOLATIONS,
  KEY_TANGENT_MODES,
  KEY_WEIGHT_MODES,
} from '../world/sequence/keys.ts'
import { MAX_DESYNC, SEQUENCE_LAYER } from '../world/sequence/trackDefaults.ts'
import { PARTICLES_AGE_UPDATES, PARTICLES_END_BEHAVIORS } from '../world/sequence/particlesTrack.ts'
import { CINE_CAMERA_FIELDS, FOCUS_METHODS } from '../world/camera/cine/lensFields.ts'

/** A number meaning `description`, with its default where it has one. */
const number = (description: string, defaultValue?: number): JsonSchemaProperty =>
  defaultValue === undefined
    ? { type: 'number', description }
    : { type: 'number', default: defaultValue, description }
/** A number of seconds meaning `description` (Unreal's `meta=(Units=s)`), with its default where it
 *  has one. */
const seconds = (description: string, defaultValue?: number): JsonSchemaProperty => ({
  ...number(description, defaultValue),
  unit: 'seconds',
})
/** A name of `names` meaning `description`. */
const named = (names: readonly string[], defaultValue: string, description: string) =>
  ({ type: 'string', enum: names, default: defaultValue, description }) as JsonSchemaProperty
/** An object the page holds, not written as JSON: what a track binds to. */
const held = (description: string): JsonSchemaProperty => ({ type: 'object', description })
const completion = named(
  ['keep', 'restore'],
  'restore',
  "What is left once the sequence stops or ends: 'restore' gives back the values found before its first write (Unreal's Restore State), 'keep' the last frame's (Keep State).",
)
/** A section's span and eases. */
const SPAN = {
  start: seconds('Its first second.'),
  end: seconds('Its last second, not before its start.'),
}
const EASES = {
  easeIn: seconds('Seconds it rises over from its start, linearly (Unreal ease in).', 0),
  easeOut: seconds('Seconds it falls over to its end, linearly.', 0),
}

/** One key of a curve (`CurveKey`, Unreal's `FMovieSceneDoubleValue`). */
const CURVE_KEY: Record<string, JsonSchemaProperty> = {
  time: seconds('When, in seconds of the sequence.'),
  value: number('The value there.'),
  interpolation: named(
    KEY_INTERPOLATIONS,
    'cubic',
    'How the curve goes on to the next key: a line, the key held, or a cubic of its tangents.',
  ),
  tangentMode: named(
    KEY_TANGENT_MODES,
    'auto',
    "How a cubic key's tangents are set: 'auto' computed flat at peaks with no overshoot, 'smartAuto' from its neighbours' handles, 'user' given and equal, 'break' given apart.",
  ),
  arriveTangent: number(
    'The slope arriving at the key, units per second; computed for an auto key.',
    0,
  ),
  leaveTangent: number('The slope leaving the key, units per second; computed for an auto key.', 0),
  weightMode: named(
    KEY_WEIGHT_MODES,
    'none',
    'Which tangents carry a weight of their own; one without is a third of the segment.',
  ),
  arriveWeight: number(
    'The arriving handle length in the plane of seconds and units, where weightMode weighs it.',
    0,
  ),
  leaveWeight: number('The leaving handle length, where weightMode weighs it.', 0),
}
/** What a channel gives outside its keys. */
const EXTRAPOLATION = {
  preInfinity: named(
    EXTRAPOLATIONS,
    'constant',
    'Before the first key: the keys again, shifted by their rise each lap, mirrored every other lap, the line through the end, the end held, or nothing.',
  ),
  postInfinity: named(EXTRAPOLATIONS, 'constant', 'After the last key, the same names.'),
}
/** A curve (`CurveSpec`, Unreal's `FMovieSceneDoubleChannel`). */
const CURVE: JsonSchemaProperty = {
  type: 'object',
  description: 'A channel of numbers.',
  properties: {
    keys: {
      type: 'array',
      items: { type: 'object', properties: CURVE_KEY, description: 'A key.' },
      description: 'Its keys, in any order.',
    },
    ...EXTRAPOLATION,
    defaultValue: number('The value of a channel with no key; omitted, it writes nothing.'),
  },
}
/** A channel of steps of values of kind `type`. */
const steps = (type: 'boolean' | 'string'): JsonSchemaProperty => ({
  type: 'object',
  description: 'A channel of values held from key to key (Unreal Bool and Byte channels).',
  properties: {
    keys: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          time: seconds('When, in seconds.'),
          value: { type, description: 'The value held from here.' },
        },
        description: 'A key.',
      },
      description: 'Its keys, in any order.',
    },
    ...EXTRAPOLATION,
    defaultValue: { type, description: 'The value of a channel with no key.' },
  },
})
/** A property a track writes. */
const BINDING = {
  target: held('The object the path starts from.'),
  property: {
    type: 'string',
    description: "The field, dotted through the objects that hold it: 'intensity', 'position.x'.",
  } as JsonSchemaProperty,
  completion,
}
const axes: JsonSchemaProperty = {
  type: 'object',
  properties: { x: CURVE, y: CURVE, z: CURVE },
  description: 'A curve per component; one left out keeps the node own.',
}

/** The schema of a sequence: its settings, its curves and steps, each kind of track and section. */
export const SEQUENCE_SCHEMA = {
  /** The settings of the sequence: its playback range, speed, loops and end. */
  sequence: {
    start: seconds('The playback range first second.', 0),
    end: seconds('The playback range last second.'),
    playRate: { type: 'number', exclusiveMinimum: 0, default: 1, description: 'Its speed.' },
    loopCount: {
      type: 'integer',
      minimum: -1,
      default: 0,
      description: 'How many times it plays again after the first; -1 forever.',
    },
    pauseAtEnd: {
      type: 'boolean',
      default: false,
      description: 'Whether it pauses on its last frame rather than ending (no completion then).',
    },
  },
  curve: CURVE,
  /** The kinds of track a sequence may hold, each with the fields its channel takes. */
  tracks: {
    number: { ...BINDING, channel: CURVE },
    bool: { ...BINDING, channel: steps('boolean') },
    enum: {
      ...BINDING,
      values: {
        type: 'array',
        items: { type: 'string', description: 'A value.' },
        description: 'The values the property takes.',
      },
      channel: steps('string'),
    },
    color: {
      ...BINDING,
      channels: {
        type: 'object',
        properties: { r: CURVE, g: CURVE, b: CURVE },
        description: 'A linear curve per component.',
      },
    },
    transform: {
      target: held('The node it moves.'),
      position: axes,
      rotation: { ...axes, description: 'Its angles in degrees, in its Euler order.' },
      scale: axes,
      completion,
    },
    event: {
      keys: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            time: number('When.'),
            name: { type: 'string', description: 'What a listener tests.' },
            payload: held('Handed to the listener as it is.'),
          },
          description: 'An event.',
        },
        description: 'Told once each time the head sweeps over it.',
      },
      repeaters: {
        type: 'array',
        items: {
          type: 'object',
          properties: { ...SPAN, name: { type: 'string', description: 'What a listener tests.' } },
          description: 'A span.',
        },
        description: 'Told at every frame the head stands within them.',
      },
      fireForwards: {
        type: 'boolean',
        default: true,
        description: 'Whether playing forwards tells them.',
      },
      fireBackwards: {
        type: 'boolean',
        default: true,
        description: 'Whether playing backwards tells them.',
      },
    },
    audio: {
      sections: {
        type: 'array',
        description: 'Its sounds.',
        items: {
          type: 'object',
          description: 'A sound.',
          properties: {
            ...SPAN,
            ...EASES,
            voice: held('The engine Sound, made with autoplay false.'),
            offset: seconds('Seconds of the sound skipped at its start.', 0),
            loop: {
              type: 'boolean',
              default: false,
              description: `Whether the voice loops: never resynced, where another is past ${MAX_DESYNC} s of drift.`,
            },
            volume: { ...CURVE, description: 'Its volume, times its ease; 1 without.' },
            pitch: { ...CURVE, description: 'Its pitch; 1 without.' },
          },
        },
      },
    },
    animation: {
      mixer: held("The model's mixer."),
      layer: {
        type: 'number',
        default: SEQUENCE_LAYER,
        description: "The layer its actions take over the model's own animation.",
      },
      completion,
      sections: {
        type: 'array',
        description: 'Its clips.',
        items: {
          type: 'object',
          description: 'A clip.',
          properties: {
            ...SPAN,
            ...EASES,
            clip: held('The clip.'),
            startOffset: seconds('Seconds of the clip cut at its start.', 0),
            endOffset: seconds('Seconds of the clip cut at its end.', 0),
            firstLoopStartOffset: seconds('Seconds into the cut clip its first lap starts at.', 0),
            playRate: {
              type: 'number',
              exclusiveMinimum: 0,
              default: 1,
              description: 'Its speed.',
            },
            reverse: {
              type: 'boolean',
              default: false,
              description: 'Whether the clip plays backwards.',
            },
            loop: {
              type: 'boolean',
              description:
                'Whether it starts again past the cut clip end, else holds it; by default when the section lasts longer.',
            },
            weight: { ...CURVE, description: 'Its weight, times its ease; 1 without.' },
          },
        },
      },
    },
    particles: {
      effect: held('The particle effect: a ParticleHandle of world.particles.add.'),
      ...SPAN,
      endBehavior: {
        type: 'string',
        enum: PARTICLES_END_BEHAVIORS,
        default: 'inactive',
        description:
          'Past the end: inactive spawns no more and lets its particles live out, clear clears them, none runs on.',
      },
      ageUpdate: {
        type: 'string',
        enum: PARTICLES_AGE_UPDATES,
        default: 'tick',
        description:
          'tick: the world time moves its age; desiredAge: the head sets it, the effect paused on the world time, stepped to the head, restarted when the head goes back.',
      },
    },
    cameraCut: {
      view: held('The view its cameras are lent to: a world.'),
      completion,
      sections: {
        type: 'array',
        description: 'Its shots.',
        items: {
          type: 'object',
          description: 'A shot.',
          properties: { ...SPAN, camera: held('The camera it looks through.') },
        },
      },
    },
  },
} as const satisfies Record<string, unknown>

/** What each lens field of a cine camera means. */
const LENS_MEANINGS: Record<keyof typeof CINE_CAMERA_FIELDS, string> = {
  focalLength: "The current focal length, millimetres, held within the lens' limits.",
  aperture: "The current aperture, an f-stop held within the lens' limits.",
  focusDistance: 'The manual focus, metres, never nearer than the lens focuses.',
  sensorWidth: "The film's width, millimetres.",
  sensorHeight:
    "The film's height, millimetres: with the focal length, the vertical field of view.",
  minFocalLength: "The lens' shortest focal length, millimetres.",
  maxFocalLength: "The lens' longest focal length, millimetres.",
  minFStop: "The lens' widest aperture, an f-stop: the pass's minAperture.",
  maxFStop: "The lens' narrowest aperture, an f-stop.",
  minimumFocusDistance: 'The nearest the lens focuses, millimetres.',
  squeezeFactor: "An anamorphic lens' squeeze.",
  bladeCount: "The diaphragm's blades.",
  cropAspectRatio: 'The aspect ratio the film is cropped to, 0 for none.',
}

/** The unit each lens field that counts in one is counted in, as Unreal's `UCineCameraComponent`
 *  declares it (`meta=(Units=mm)`): the focal lengths, the film and the nearest focus in
 *  millimetres, the manual focus in metres; an f-stop, a squeeze, a count and a ratio in none. */
const LENS_UNITS: Partial<Record<keyof typeof CINE_CAMERA_FIELDS, SettingUnit>> = {
  focalLength: 'millimetres',
  focusDistance: 'metres',
  sensorWidth: 'millimetres',
  sensorHeight: 'millimetres',
  minFocalLength: 'millimetres',
  maxFocalLength: 'millimetres',
  minimumFocusDistance: 'millimetres',
}

/** The schema of a cine camera: its lens fields, bounds and defaults from the table it checks its
 *  writes by, their units (`LENS_UNITS`), and its focus method. */
export const CINE_CAMERA_SCHEMA: Record<string, JsonSchemaProperty> = {
  ...Object.fromEntries(
    Object.entries(CINE_CAMERA_FIELDS).map(([field, rule]) => {
      const { default: value, minimum } = rule,
        { maximum, integer } = rule as { maximum?: number; integer?: boolean }
      const kind = integer ? 'integer' : 'number'
      const meaning = LENS_MEANINGS[field as keyof typeof CINE_CAMERA_FIELDS]
      const top = maximum === undefined ? {} : { maximum }
      const unit = LENS_UNITS[field as keyof typeof CINE_CAMERA_FIELDS]
      return [
        field,
        {
          type: kind,
          default: value,
          minimum,
          ...top,
          ...(unit && { unit }),
          description: meaning,
        },
      ]
    }),
  ),
  focusMethod: named(
    FOCUS_METHODS,
    'manual',
    'What the camera hands its depth of field pass: nothing, its manual focus and lens, or a focus of 0 that turns it off.',
  ),
}
