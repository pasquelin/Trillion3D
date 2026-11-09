// What a playing sequence of 200 tracks costs the processor a frame (`animation.sequence`): 120
// cubic curves, 30 transforms of nine curves, 20 booleans, 10 enums, 10 colours, 10 event tracks —
// on the engine's own nodes, whose writes reach the transform tree, then on nodes heard by nobody,
// the sequence's own cost; and a jump, each channel finding its key again by search.
import { measure } from '../../core/measure.ts'
import { rapport } from '../../core/report.ts'
import {
  LOAD_SECONDS,
  loadSequence,
  looseNode,
} from '../../../packages/sdk-core/src/world/sequence/sequenceLoad.fixture.ts'
import type { Sequence } from '../../../packages/sdk-core/src/world/sequence/sequenceTypes.ts'

const FRAME = 1 / 60
/** Each case: the sequence and how the timed call moves it. */
type Played = { sequence: Sequence; move: (sequence: Sequence) => number }
const playing: Played['move'] = (sequence) => (sequence.update(FRAME), sequence.time)
let jump = 0
const jumping: Played['move'] = (sequence) => {
  jump = (jump + 7.31) % LOAD_SECONDS
  sequence.seek(jump)
  return sequence.time
}

const sequences = await measure<Played, number>({
  name: 'sequence frame',
  fichier: [
    'packages/sdk-core/src/world/sequence/sequencePlayer.ts',
    'packages/sdk-core/src/world/sequence/curveChannel.ts',
  ],
  cas: [
    {
      name: '200 tracks, one frame, engine nodes',
      input: { sequence: loadSequence().sequence, move: playing },
      size: 200,
    },
    {
      name: '200 tracks, one frame, nodes heard by nobody',
      input: { sequence: loadSequence({ node: looseNode }).sequence, move: playing },
      size: 200,
    },
    {
      name: '200 tracks, one jump, engine nodes',
      input: { sequence: loadSequence().sequence, move: jumping },
      size: 200,
    },
  ],
  calculation: ({ sequence, move }) => move(sequence),
  motif:
    'no oracle: each value is pinned to Unreal 5.8 references by packages/sdk-core/src/world/sequence/*.test.ts',
  options: { tours: 200, budgetMs: 1500 },
})

rapport('sequence', [sequences])
