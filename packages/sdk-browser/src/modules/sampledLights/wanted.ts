// Whether an image would draw or write with the sampled lighting's code, read while the code has not
// arrived (`SAMPLED_LIGHTS_SLOT.wanted`, `./engine.ts`): from its settings and the module's word alone,
// so a frame that wants none fetches no byte of the sampled lighting.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followSampledLights } from './sampledRead.ts'

/**
 * Whether the image would draw with the sampled lighting: the module runs and the settings light the
 * view with it (`followSampledLights`'s `sampledLights`: the world's gate, else the setting). A
 * SUPERSET of what the code draws or writes: every pass its points encode, and every record it leaves
 * the other owners, is behind that same read — the lights' power, the samples before the marking, the
 * fog's volume, the lit pass's and the nearest translucent layer's lighting, the debug views, the
 * hair's draws and the translucent light volume's cells —, whatever the view (an unlit view measures the
 * lights' power all the same). Read only while the code is absent, which has made nothing to give
 * back; once it arrived, its passes run at every image whatever this says, and with the settings off
 * they give back what they keep of the view, as they did before they moved — a world's stop gives
 * back all at once (`./stop.ts`). Allocation-free.
 */
export const sampledLightsWanted = (rt: WebgpuPagesRuntime) => followSampledLights(rt).sampledLights
