// The animation graph's family (`families.animationGraph`): the state machine, its blend spaces,
// its marker sync and its parameters (`sdk-core/src/world/animation/graph/`), and the mixer's
// update of layers, masks, fades, montages, events and root motion (`mixerRich.ts`), installed in
// the mixers as this chunk arrives — fetched by the first `animation.graph`, or by the first frame
// a mixer asks that update in. A page that asks neither downloads none of it.
import { installRich } from '../../../sdk-core/src/world/animation/mixerRich.ts'

export { createGraph } from '../../../sdk-core/src/world/animation/graph/animationGraph.ts'

installRich()
