import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../math/src/wgsl/consts.ts'
import { REFLECTION_CONSTANTS_WGSL } from './constantsWgsl.ts'

/**
 * WHAT ANSWERED A RAY, as the view of the stages paints it (`'reflection-stages'`, `debugView.ts`), each stage's colour fixed: the screen
 * red, the meshes' fields green, the scene — the global field's march or the scene's triangles — blue, the radiance cache cyan, the screen
 * looked at again past the field white, a ray that met nothing and left the scene for the sky or the background yellow, and one no stage
 * settled, which takes what a camera ray along it shows (`reflectionMiss`), magenta. Each colour's three channels are on or off, so a
 * crop of the view reads by eye.
 */
const REFLECTION_STAGE_HUES = {
  screen: [1, 0, 0],
  meshes: [0, 1, 0],
  scene: [0, 0, 1],
  cache: [0, 1, 1],
  distant: [1, 1, 1],
  nothing: [1, 1, 0],
  unsettled: [1, 0, 1],
} as const

/** The stages in the order their numbers name them (`REFLECTION_STAGE_*`). */
const REFLECTION_STAGES = Object.keys(
  REFLECTION_STAGE_HUES,
) as readonly (keyof typeof REFLECTION_STAGE_HUES)[]

const stageName = (stage: string) => `REFLECTION_STAGE_${stage.toUpperCase()}`

/** The three bits of each stage's colour (red the lowest), three a stage from the lowest, in one word. */
const HUES = REFLECTION_STAGES.reduce(
  (word, stage, k) =>
    word +
    ((REFLECTION_STAGE_HUES[stage] as readonly number[]).reduce(
      (bits, on, c) => bits + on * 2 ** c,
      0,
    ) <<
      (3 * k)),
  0,
)

/**
 * THE VIEW OF THE STAGES IN THE TRACE (`REFLECTION_STAGE_VIEW`, the view's flag, set while `'reflection-stages'` is drawn): each stage
 * writes, in place of the light its ray brought back, its stage's colour (`reflectionShownBy`, `reflectionStageColour`) into the fresh
 * texel, which the view shows as it stands — the denoising after it runs on the colours and nothing reads them but the view; off, the light
 * itself, the flag's one test. `reflectionAnswered` is the scene stage's end, which its ray's write reads (`reflectionSceneStage`).
 */
export const REFLECTION_STAGE_VIEW_WGSL = wgslBlock(
  'REFLECTION_STAGE_VIEW_WGSL',
  [REFLECTION_CONSTANTS_WGSL],
  `${wgslConsts(Object.fromEntries(REFLECTION_STAGES.map((stage, k) => [stageName(stage), k])))}
const REFLECTION_STAGE_HUES:u32=${HUES}u;
var<private> reflectionAnswered:u32=REFLECTION_STAGE_SCENE;
fn reflectionStageColour(stage:u32)->vec3f{
 let hue=(REFLECTION_STAGE_HUES>>(3u*stage))&7u;
 return vec3f(f32(hue&1u),f32((hue>>1u)&1u),f32((hue>>2u)&1u));
}
fn reflectionShownBy(radiance:vec3f,stage:u32)->vec3f{
 if(!reflectionDone(REFLECTION_STAGE_VIEW)){return radiance;}
 return reflectionStageColour(stage);
}`,
)
