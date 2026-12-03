// The animation family's page words: the page's `animation`, with the animation graph of its own
// family, and the sequence player and the film camera of the cinematics family — their code fetched on
// first use, so the CDN core holds none of it (`../animation/graphCode.ts`,
// `../cinematics/cinematicsCode.ts`). The clips', mixers', graphs', sequences' and film camera's
// types are the animation module's public face, which the public index publishes beside them
// (`world/animation/index.ts` and its parts' in the core).
export { animation, type AnimationGraphCalls } from './animationFamily.ts'
export type { CineCalls, FilmCamera, SequenceCalls } from './cinematicsFamily.ts'
