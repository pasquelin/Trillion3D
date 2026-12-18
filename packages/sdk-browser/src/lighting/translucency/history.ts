/** The images a still view takes to make its volume whole, the history blended in by `share` each: the error of the first image is
 *  that share to the power of the images, whole once it is under a step of eight bits. The translucent light volume's horizon
 *  (`../../modules/translucentLightVolume/gpu.ts`), the translucency global illumination volume's (`../translucentBounce/frame.ts`) and
 *  the fog's (`historyHorizon`, `../fog/layout.ts`). */
export function historyImages(share: number) {
  if (!(share > 0) || share >= 1) return 1
  const images = Math.log(1 / 256) / Math.log(share)
  return Math.ceil(images)
}
