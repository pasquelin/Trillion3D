// The fields of a particle emitter's schema that say how its sprites are drawn
// (`particleEmitterSchema.ts`): their facing, their stretch, their picture, their order; or a
// ribbon, or a mesh a particle.
import { flag, number, object, range, vector, type Fields } from './particleSchemaKit.ts'
import { PARTICLE_FLOORS } from '../modules/particles/particleBounds.ts'

/** A whole number of 1 or more. */
const whole = (description: string): Fields[string] => ({
  type: 'integer',
  minimum: 1,
  description,
})

const FLIPBOOK = object(
  'Its sprite’s picture, a grid of frames played over its life (Niagara’s SubUV); none, a round disc.',
  {
    image: {
      type: 'object',
      description:
        'The picture, an ImageBitmap decoded without premultiplying nor converting its colours: sRGB colours, a straight opacity.',
    },
    grid: vector('Frames across and down the picture, row after row from the top left.', [1, 1], 2),
    frames: whole('Frames it plays, from the first; every frame of the grid by default.'),
    mode: {
      type: 'string',
      enum: ['life', 'rate', 'random'],
      default: 'life',
      description:
        'life: once round its frames over its life; rate: rate frames a second, round and round; random: one frame drawn at birth.',
    },
    rate: number('Frames a second, in rate mode.', 30, PARTICLE_FLOORS['flipbook.rate']),
    startFrame: range('The frame a particle starts at, drawn at its birth.', 0),
    blend: flag('Blends each frame into the next by the time between them.'),
  },
  ['image'],
)

/** How an emitter's sprites are drawn: their facing, their stretch, their picture, their order. */
export const LOOK: Fields = {
  align: {
    type: 'string',
    enum: ['camera', 'velocity'],
    default: 'camera',
    description: 'camera: across the view; velocity: along its velocity as seen (rain, sparks).',
  },
  stretch: number(
    'Seconds of its travel a velocity-aligned sprite is lengthened by: a streak.',
    0,
    PARTICLE_FLOORS.stretch,
  ),
  flipbook: FLIPBOOK,
  sort: {
    type: 'string',
    enum: ['none', 'viewDepth', 'viewDistance'],
    default: 'none',
    description:
      'The order its particles are drawn in each image: as they lie, or the farthest first along the view or from the eye (smoke).',
  },
  sortPriority: number(
    'Overrides the pools’ order by distance: a pool of a lower priority is drawn behind one of a higher, wherever each stands.',
    0,
  ),
  sortOrderHint: number(
    'Its place among the pools of one effect (one place, one priority): the lower drawn first, behind — smoke of 0 behind fire of 1.',
    0,
  ),
  emitterOrder: number(
    'Its emitter’s rank in its effect, among the pools of one effect and one hint: the lower drawn first, whatever order the pools were made in.',
    0,
  ),
  ribbon: object(
    'Drawn as one ribbon through its live particles from the oldest to the newest instead of sprites: a trail, a streamer, a bolt.',
    {
      uv: {
        type: 'string',
        enum: ['segments', 'age'],
        default: 'segments',
        description:
          'segments: the picture stretched once over its particles, the newest at the start; age: each particle at its share of its life, the picture flowing with them.',
      },
    },
  ),
  mesh: object(
    'Drawn as a mesh a particle instead of a sprite, scaled by its size, turned, in its colour; a ribbon draws in its place.',
    {
      positions: {
        type: 'array',
        items: { type: 'number', description: 'One coordinate.' },
        description: 'Its vertices, three numbers each, metres at a size of 1.',
      },
      indices: {
        type: 'array',
        items: { type: 'integer', minimum: 0, description: 'A vertex number.' },
        description:
          'Three vertex numbers a triangle, counterclockwise seen from outside; absent, every three vertices make one.',
      },
      facing: {
        type: 'string',
        enum: ['tumble', 'velocity'],
        default: 'tumble',
        description:
          'tumble: turned by its rotation and spin about an axis drawn at its birth; velocity: its x axis along its velocity, turning about it.',
      },
    },
    ['positions'],
  ),
}
