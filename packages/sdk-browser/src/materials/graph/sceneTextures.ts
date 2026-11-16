import type { SceneTextureId } from '../../../../sdk-core/src/world/material/postProcessMaterial.ts'

/** The number each scene texture goes by in the post-process pass (`ppScene`, `ppSceneSize`): the reference's own numbering of the images
 *  a material reads, so a pass written for either reads the same ids. Read by the compiler's scene
 *  texture nodes (`nodesScene.ts`) and by the pass that binds the images (`postLayout.ts`). */
export const SCENE_TEXTURE_NUMBERS: Readonly<Record<SceneTextureId, number>> = {
  sceneColor: 0,
  sceneDepth: 1,
  customDepth: 13,
  postProcessInput0: 14,
  customStencil: 25,
}
