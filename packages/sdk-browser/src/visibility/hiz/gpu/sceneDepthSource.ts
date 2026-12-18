import { computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import type { HizDepthSource } from './shader.ts'
import { LEVEL0_WRITTEN_BINDINGS, LEVEL0_WRITTEN_READS } from './workDepthSource.ts'

/**
 * THE PYRAMID BUILT AGAIN OVER THE SCENE'S DEPTH: its first pass reads each pixel's depth in the
 * scene's depth attachment and writes it into level 0 as it goes, as the image's own build does
 * over the visibility buffer (`workDepthSource.ts`, whose group 0 and level-0 writes it shares). A
 * raster drawn into the depth after the image's build — the grass's blades (`bladesFrame.ts`) —
 * then needs no colour target of its own for level 0: the build takes the depth it drew. Where it
 * drew nothing, the depth holds what the export wrote there from the very word level 0 was written
 * from (`depthExportShader`, `exportWgsl.ts`: the visibility buffer's `depthAt`, or level 0 itself),
 * a `depth32float` keeping a float of [0, 1] whole: level 0 is written again with its own words, and
 * the pyramid is the one the build over level 0 makes, bit for bit.
 */
export const HIZ_SCENE_DEPTH_SOURCE: HizDepthSource = {
  bindings: `${LEVEL0_WRITTEN_BINDINGS}@group(1) @binding(0) var sceneDepth:texture_depth_2d;
`,
  reads: `/** The opaque depth of pixel \`q\`: the scene's depth, which the export cleared to the
 *  background past the viewport. */
fn hizOpaqueAt(q:vec2i)->f32{return textureLoad(sceneDepth,q,0);}
${LEVEL0_WRITTEN_READS}`,
  decls: [],
}

/** The build's group 1 over the scene's depth: the depth attachment. */
export const hizSceneDepthEntries = (): GPUBindGroupLayoutEntry[] => [
  computeTextureEntry(0, 'depth'),
]
