import { idleTooLong } from './idleKeep.ts'

/** What a view's layered textures remember beside the textures: their device and size, the layers they have room for, and the most asked since the window of keeping began. */
export interface LayerRoom {
  device: GPUDevice
  width: number
  height: number
  capacity: number
  /** The window of keeping: the most layers asked in it, whether it asked the extra part, and the image it began at. */
  mostCount: number
  mostAlso: boolean
  since: number
  /** Whether the window before the current one asked for the extra part: it stays while the current window asks it or that one did, so a window's start does not remake the set. */
  alsoBefore: boolean
  /** The last image whose ask the window folded (`layers`, or `keep` for an image that asked nothing). */
  foldedAt: number
}

/** What a family of layered textures says of its sets, once: `make` builds the textures for a room
 *  of `room` layers at `width` by `height` on `device` and whether the extra part is wanted; `lacks`
 *  says a kept set does not match the extra part wanted; `ended` lets go what a set's records named
 *  of the image over (`keep`); `retire` hands each texture of a set let go to the retire list of its
 *  device (`frameRetire.ts`, at once where the device was `replaced`). */
export interface LayerFamily<H extends LayerRoom> {
  make(
    room: number,
    also: boolean,
    device: GPUDevice,
    width: number,
    height: number,
  ): Omit<H, keyof LayerRoom>
  lacks?(have: H, also: boolean): boolean
  ended?(held: H): void
  retire(held: H, replaced: boolean): void
}

/**
 * THE LAYERED TEXTURES OF A VIEW, one set a view, made for the most layers asked in the window of `IDLE_KEEP_IMAGES` images that ends at `frame`
 * (so that runs of different counts do not remake them by turns): grown at once when more are asked, kept while the window asks fewer, made again at the most
 * asked when a window ends below what they hold. The extra part (`also`) is kept the same way: once asked it stays while the window asks it, and goes when a window ends without it.
 * A view that asks nothing in an image is folded by `keep` (called once an image of the view), so the window ends whether or not `layers` is called. A set kept
 * makes nothing: the window is folded into the set's own fields.
 */
export function perViewLayers<H extends LayerRoom>(family: LayerFamily<H>) {
  const held = new WeakMap<object, H>()
  /** The view's set let go (retired with the frame; at once when its device was `replaced`). */
  function release(key: object, replaced = false) {
    const old = held.get(key)
    if (!old) return
    held.delete(key)
    family.retire(old, replaced)
  }
  /** Image `frame` is over: what the set's records named of it is let go (`ended`); where the view asked for no layers in it (nothing more is done where `layers` folded it), the window folds the empty ask, so that a run of images without an ask ends the window too; a set bigger than the window asked is let go. */
  function keep(key: object, frame: number) {
    const have = held.get(key)
    if (!have) return
    family.ended?.(have)
    if (have.foldedAt === frame) return
    have.foldedAt = frame
    if (!idleTooLong(frame, have.since)) return
    // The window is over: the next starts from no ask.
    const endedCount = have.mostCount
    have.alsoBefore = have.mostAlso
    have.mostCount = 0
    have.mostAlso = false
    have.since = frame
    if (endedCount < have.capacity) release(key)
  }
  function layers(
    key: object,
    device: GPUDevice,
    width: number,
    height: number,
    count: number,
    frame: number,
    also = false,
  ): H {
    const have = held.get(key)
    let room = count
    let wanted = also
    let mostCount = count
    let mostAlso = also
    let since = frame
    let alsoBefore = false
    if (have?.device === device && have.width === width && have.height === height) {
      have.mostCount = Math.max(have.mostCount, count)
      have.mostAlso ||= also
      if (idleTooLong(frame, have.since)) {
        // The window is over: the room is what it asked at most, and the next window starts from this image's ask.
        room = have.mostCount
        wanted = have.alsoBefore = have.mostAlso
        have.mostCount = count
        have.mostAlso = also
        have.since = frame
      } else {
        room = Math.max(count, have.capacity)
        wanted = have.mostAlso || have.alsoBefore
      }
      have.foldedAt = frame
      if (have.capacity === room && !family.lacks?.(have, wanted)) return have
      mostCount = have.mostCount
      mostAlso = have.mostAlso
      since = have.since
      alsoBefore = have.alsoBefore
    }
    release(key, !!have && have.device !== device)
    const made = {
      device,
      width,
      height,
      capacity: room,
      mostCount,
      mostAlso,
      since,
      alsoBefore,
      foldedAt: frame,
      ...family.make(room, wanted, device, width, height),
    } as H
    held.set(key, made)
    return made
  }
  return { layers, release, keep }
}
