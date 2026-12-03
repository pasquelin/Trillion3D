// What a shadow frame's scratch and its raster's frame name once an image drew into them, and what
// they read once the frame let go of it: the frame end's tests (`pagedShadowFrameEnd.test.ts`) and the
// dropped image's (`pagedShadowImageDropped.test.ts`) read both.

/** What the projection's source and target and the marking's view of an image that drew name
 *  (`fillOpaqueSource`, `fillTarget`, `fillMarkingView`): an object a field. */
export const imageInputs = () => {
  const named = (fields: readonly string[]) =>
    Object.fromEntries(fields.map((field) => [field, {} as object | undefined]))
  const view = named(OF_MARKING_VIEW)
  return {
    opaque: named(OF_OPAQUE),
    target: named(OF_TARGET),
    markingView: view,
    marking: { view: view as object | undefined },
  }
}
const OF_OPAQUE = [
  ...['depth', 'normalRough', 'flags', 'subsurface', 'lobes'],
  ...['deferredView', 'directLights', 'tileLights'],
]
const OF_TARGET = ['suns', 'locals', 'lightGrid', 'capsule', 'hairShadow']
const OF_MARKING_VIEW = [
  ...['depth', 'normalRough', 'flags', 'view', 'directLights', 'tileLights', 'lightGrid'],
  ...['lightPagedShadowIds', 'sunMapIds', 'front', 'water', 'hair', 'samples', 'frontSamples'],
]

/** A set's frame scratch as an image that drew into `encoder` leaves it (`pagedShadowFrameOf`,
 *  `encodePagedShadowFrame`, `projectionContext`): its frame naming the encoder, a camera and the plan, its
 *  projection held, its context the device, the depth pyramid and the camera's view, its raster's
 *  list the lights drawn, its projection's source and target and its marking's view the image's
 *  inputs. */
export function drawnScratch(encoder: GPUCommandEncoder) {
  const frame = { encoder, cam: {}, plan: {} }
  const holding = { frame, views: [{}] }
  const context = { device: {}, hizDepth: {}, camera: { view: [1] as number[] | undefined } }
  const raster: ({ id: string } | undefined)[] = [{ id: 'sun' }, { id: 'lamp' }]
  return {
    ...{ projecting: true, frame, holding, held: holding as typeof holding | undefined },
    ...{ context, raster },
    ...imageInputs(),
  }
}

/** The raster's frame of the image that drew `scratch`'s lights (`encodePagedShadowRaster`). */
export const drawnRaster = (scratch: ReturnType<typeof drawnScratch>) => ({
  frame: {
    ...{ device: {} as object | undefined, lights: scratch.raster as unknown },
    ...{ throttle: {} as object | undefined, atlas: {} as object | undefined },
  },
})

/** What `scratch` and the raster's frame `raster` still name of the frame that drew, whether it is
 *  still projecting, and the length of the raster's list. */
export const namedBy = (
  scratch: ReturnType<typeof drawnScratch>,
  raster: ReturnType<typeof drawnRaster>,
) => [
  ...[scratch.frame.encoder, scratch.frame.cam, scratch.frame.plan],
  ...[scratch.held, scratch.holding.frame, scratch.holding.views, scratch.projecting],
  ...[scratch.context.device, scratch.context.hizDepth, scratch.context.camera.view],
  ...[...scratch.raster, scratch.raster.length],
  ...[raster.frame.device, raster.frame.lights, raster.frame.throttle, raster.frame.atlas],
  ...OF_OPAQUE.map((field) => scratch.opaque[field]),
  ...OF_TARGET.map((field) => scratch.target[field]),
  ...OF_MARKING_VIEW.map((field) => scratch.markingView[field]),
  scratch.marking.view,
]

/** What `namedBy` reads once the frame let go: nothing, the raster's list two entries long still. */
export const LET_GO = [
  ...[undefined, undefined, undefined],
  ...[undefined, undefined, undefined, false],
  ...[undefined, undefined, undefined],
  ...[undefined, undefined, 2],
  ...[undefined, undefined, undefined, undefined],
  ...[...OF_OPAQUE, ...OF_TARGET, ...OF_MARKING_VIEW].map(() => undefined),
  undefined,
]
