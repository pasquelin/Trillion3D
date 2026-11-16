import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'

/**
 * What a controller on a arm camera offers the world's controls besides `update`, which does both
 * halves at once for a page that steps it: the world's loop advances it ahead of the frame — the
 * keys, the body — and places the camera once the frame's animation and physics have drawn what
 * the arm hangs from (`session/world/frames/frames.ts`), never a frame late.
 */
export interface ArmControls {
  /** Lives `delta` seconds of the avatar: its input, its body; the camera waits for `place`. */
  advance(delta: number): void
  /** Places the camera on the arm; returns whether it moved, and emits `change` when it did. */
  place(): boolean
  /** Lives `delta` seconds unpossessed: the body stands or falls, no input, no camera. */
  rest?(delta: number): void
  /** Possessed again: the camera another avatar left is taken as its own, the look levelled at the
   *  body's turn (Unreal's `SetControlRotation(GetActorRotation())`), the arm snapped. */
  resume?(): void
  /** A setting of its arm camera was written (`world.controls.arm…`): what a frame of the arm
   *  branches on is worked out again then, never in a frame (`ArmCamera.heard`). */
  armChanged(): void
  /** Let go: what the avatar held of the player's input is released (a avatar's alone). */
  release?(): void
  /** Writes into `out` the eyes of the avatar — Unreal's `GetActorEyesViewPoint`: the character's
   *  eye, unbobbed, a avatar's body's origin —; `false` before it has one. */
  eyes(out: Float64Array): boolean
  /** The world's camera changed: the character keeps its body, a avatar its keys, its look and its
   *  arm, and each places `camera` — now while in hand (`placed`), where it placed the last; once
   *  taken again while let go. */
  follow?(camera: Camera, placed: boolean): void
}
