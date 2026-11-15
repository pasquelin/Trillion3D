import { animation as clips } from '../../../sdk-core/src/world/animation/family.ts'
import { richUpdate, type Mixer } from '../../../sdk-core/src/world/animation/mixer.ts'
import type {
  AnimationGraph,
  GraphDefinition,
} from '../../../sdk-core/src/world/animation/graph/graphTypes.ts'
import type { SequenceCalls } from './cinematicsFamily.ts'
import { families } from '../session/host/families.ts'
import { throughWorlds } from '../modules/animation/engine.ts'

/** What the page's `animation` family adds to the clips and mixers: an animation graph, whose code
 *  is fetched on first use (`animationGraph`). */
export interface AnimationGraphCalls {
  /**
   * An animation graph playing on `mixer` from the next update: a state machine of clips and blend
   * spaces — Unreal's animation state machine. Each update it reads its parameters (set by the
   * page, read by a function, or off a body), takes the first way out of its state whose rule
   * holds and cross-fades into the next, gives each blend space's clips their weights at the
   * reading, synced on their markers, and sets its actions' weights and times; the mixer blends
   * them by their layer and bones, with their root motion. Its code is fetched on the first call,
   * a family of its own: hence the promise. A state, a way or a parameter it cannot read is refused
   * by name (`RangeError`).
   * @param mixer - The mixer it plays its clips on.
   * @param definition - Its states, ways, parameters and body.
   * @example const graph = await animation.graph(mixer, { states: { idle: { clip: idle }, walk: { clip: walk } }, parameters: { speed: 0 }, transitions: [{ from: 'idle', to: 'walk', when: [{ param: 'speed', op: '>', value: 0.1 }] }] })
   */
  graph(mixer: Mixer, definition: GraphDefinition): Promise<AnimationGraph>
}

// A call or an update that will need the mixers' update of layers, masks, fades, listeners or
// root motion fetches it at once, with the graph's family: the core holds neither (`mixerRich.ts`).
// While worlds exist and none runs its animation, the fetch waits for the first that starts it
// (`throughWorlds`).
richUpdate.fetch = throughWorlds(() => void families.animationGraph.get())

/** The `animation` family of the page: the clips and mixers (`world/animation`), and what is
 *  fetched on first use — the graph (`AnimationGraphCalls`, its own family) and the sequences and
 *  curves (`SequenceCalls`, the cinematics family). One object, whatever a page asks of it. */
export const animation: typeof clips & AnimationGraphCalls & SequenceCalls = {
  ...clips,
  graph: async (mixer, definition) =>
    (await families.animationGraph.load()).createGraph(mixer, definition),
  sequence: async (root, spec) => (await families.cinematics.load()).createSequence(root, spec),
  curve: async (spec) => (await families.cinematics.load()).createCurve(spec),
}
