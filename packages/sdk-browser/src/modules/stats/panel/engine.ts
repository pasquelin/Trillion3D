/** The stats panel's light door to the rest of the engine: the writes of page elements it makes
 *  over a canvas, each made only when it changes, which the engine's loading indicator over a
 *  world's canvas makes with too (`session/world/loading/indicator.ts`). */
export { fill, make, put, setAttr } from './dom.ts'
