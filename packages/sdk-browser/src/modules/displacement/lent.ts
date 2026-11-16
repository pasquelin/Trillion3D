// The tessellation as the renderer reaches it: the follow of a raster's instance
// (`visibility/raster/room.ts`) and the shadow maps' chain over it (`lighting/shadows/vsm/frame/
// vsmProject.ts`), lent by the `displacement` family's code as it loads (`./displacementCode.ts`),
// none before. Read side, always loaded: while the code is absent no raster holds an instance and
// the image tessellates nothing (`tessellationWanted`), its displaced surfaces drawn flat by the
// ordinary raster and cast flat into the shadow maps — the image of `tessellation` off.
import type { followTessellation as follow } from './follow.ts'
import type { vsmShadowTessellation as shadowChain } from './shadows/shadowChain.ts'

/** What the code lends: the follow of a raster's instance and the shadow maps' chain of a frame. */
type TessellationCode = { follow: typeof follow; shadow: typeof shadowChain }

/** What the code lent, none before it arrived. */
let lent: TessellationCode | undefined

/** Lends the code's tessellation: told once, by the code as its family loads it. */
export const lendTessellation = (code: TessellationCode) => void (lent = code)

/** Whether the code arrived: the image may tessellate (`tessellationWanted`). */
export const tessellationArrived = () => lent !== undefined

/** The raster's instance kept as `asked` says (`followTessellation`, `./follow.ts`): nothing while
 *  the code is absent, which made none. */
export const followTessellation: typeof follow = (
  held,
  device,
  work,
  lists,
  asked,
  clipping,
  rasters,
) => lent?.follow(held, device, work, lists, asked, clipping, rasters)

/** The shadow maps' tessellation of this frame (`./shadows/shadowChain.ts`): none while the code is
 *  absent, the casters drawn as the flat triangles they are made of. */
export const vsmShadowTessellation: typeof shadowChain = (rt, device, vsm, pageLayout) =>
  lent?.shadow(rt, device, vsm, pageLayout)
