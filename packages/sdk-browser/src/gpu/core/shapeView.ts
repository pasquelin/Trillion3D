import { ledgerAdmitted, type HeldAllocation } from './deviceLedger.ts'

/** What a kind of view is made with: what it is, which a refusal names, the bytes a shape asks, and the view made of a shape for
 *  the bytes asked — one record a kind, made once. A view keeps its own copy of the shape it is made of: its caller may write the
 *  shape it asks with again at the next image. */
export interface ShapeMaker<S, V> {
  readonly what: string
  bytes(shape: S): number
  make(device: GPUDevice, shape: S, asked: number): V
}

/** Where a view is held between images, and why the budget last refused one. */
export interface ShapeHolder<V> {
  view?: V
  why?: string
}

/**
 * The view `shape` asks, as every view of a shape is made, held by `holder`: the one it holds while it was made for the same
 * shape (`same`) — asked at each image, it makes nothing —, else made, the held one given back, where the device's budget leaves
 * room for the bytes it asks (`ledgerAdmitted`, the bytes the held view gives back credited); none where it does not, with the
 * reason in `holder.why`, which names `maker.what`.
 */
export function shapeView<S, V extends HeldAllocation>(
  holder: ShapeHolder<V>,
  device: GPUDevice,
  same: boolean,
  shape: S,
  maker: ShapeMaker<S, V>,
): V | undefined {
  const held = holder.view
  if (held && same) {
    holder.why = undefined
    return held
  }
  return admitView(holder, device, shape, maker)
}

/** The view of `shape` made where the budget admits it, the held one given back (`shapeView`). A function of its own: the closure
 *  that makes the view reads the call's arguments, which would put them in a context `shapeView` made at every call, the held
 *  view's too. */
function admitView<S, V extends HeldAllocation>(
  holder: ShapeHolder<V>,
  device: GPUDevice,
  shape: S,
  maker: ShapeMaker<S, V>,
) {
  const asked = maker.bytes(shape)
  const { value, why } = ledgerAdmitted(device, {
    held: holder.view,
    asked,
    what: maker.what,
    make: () => maker.make(device, shape, asked),
  })
  holder.view = value
  holder.why = why
  return value
}
