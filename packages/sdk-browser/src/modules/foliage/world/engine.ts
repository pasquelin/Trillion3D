/**
 * The foliage's world door to the core: the module's word on a world — whether its copies that scale
 * with the density are drawn (`foliageDrawnIn`), turned by its life (`turnFoliage`) — and the
 * refusal of a call that needs the module while it is off (`refuseFoliageOff`, over the world's word
 * `foliageStateOf` reads), which a model's surface read and the world's queries at once make. It
 * reaches none of the queries' code: the surfaces and their queries load behind the code families
 * (`check:module-borders`).
 */
export { foliageDrawnIn, foliageStateOf, refuseFoliageOff, turnFoliage } from './word.ts'
