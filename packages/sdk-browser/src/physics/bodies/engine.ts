/** The bodies part's light door to the rest of the engine: whether a node holds a body, which the
 *  saved scene and the assemblies' cells read, and the layout of the moving bodies about a point
 *  the session writes (`PhysicsSession.bodiesNear`), which the grass's pushers read
 *  (`check:module-borders`). */
export { hasBody } from './bodied.ts'
export {
  NEAR_BODY_FLOATS,
  writeNearCharacter,
  writeNearRow,
  type NearCharacter,
} from './nearBody.ts'
