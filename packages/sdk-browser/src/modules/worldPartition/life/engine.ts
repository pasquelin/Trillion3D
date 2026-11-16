/**
 * The world partition's life door to the world's parts: the module's life in a world
 * (`createPartitionLife`), which its manager starts, turns and stops
 * (`session/world/worldModules.ts`). It reaches none of the partition's code: the `partition`
 * family is read where it arrived, never fetched.
 */
export { createPartitionLife } from './life.ts'
