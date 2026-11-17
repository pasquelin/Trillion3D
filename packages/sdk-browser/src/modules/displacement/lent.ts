// The tessellation as the renderer reaches it: the follow of a raster's instance
// (`visibility/raster/room.ts`), the kernels it binds, which the image's word waits for
// (`visibility/tessellation/ready.ts`), and the shadow maps' chain over it (`modules/shadows/pagedShadow/frame/
// pagedShadowProject.ts`), lent by the `displacement` family's code as it loads (`./displacementCode.ts`),
// none before. Read side, always loaded: while the code is absent no raster holds an instance and
// the image tessellates nothing (`tessellationWanted`), its displaced surfaces drawn flat by the
// ordinary raster and cast flat into the shadow maps — the image of `tessellation` off.
import type { followTessellation as follow } from './follow.ts'
import type { createTessellationPrograms } from './programs.ts'
import type {
  askShadowChain,
  pagedShadowMapTessellation as shadowChain,
} from './shadows/shadowChain.ts'
import type { GraphRasters } from '../../materials/graph/graphRasters.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** What the code lends: the follow of a raster's instance, the kernels' programs, the shadow
 *  maps' chain of a frame and its ask ahead. */
type TessellationCode = {
  follow: typeof follow
  programs: typeof createTessellationPrograms
  shadow: typeof shadowChain
  askShadows: typeof askShadowChain
}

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

/** Every pipeline of the kernels an instance binds on `device`, under the plane switch `clipping`
 *  and the session's graph outputs `rasters` (`createTessellationPrograms`): the same objects as
 *  the raster's instance binds, made once a device. None while the code is absent. */
export const tessellationPrograms = (device: GPUDevice, clipping: boolean, rasters: GraphRasters) =>
  lent?.programs(device, clipping, rasters).all

/** The shadow maps' chain's programs asked ahead by their own set (`askShadowChain`), never in
 *  the image's word: nothing while the code is absent. */
export const askTessellationShadows = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  void lent?.askShadows(rt, device)

/** The shadow maps' tessellation of this frame (`./shadows/shadowChain.ts`): none while the code is
 *  absent, the casters drawn as the flat triangles they are made of. */
export const pagedShadowMapTessellation: typeof shadowChain = (
  rt,
  device,
  pagedShadow,
  pageLayout,
) => lent?.shadow(rt, device, pagedShadow, pageLayout)
