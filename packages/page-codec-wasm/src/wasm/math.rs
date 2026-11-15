//! Raw ABI of the shared buffer and the calculation batches: no `wasm-bindgen`, only integers and
//! byte offsets in linear memory.
//!
//! The buffer is allocated here as `f64`, so it is eight-byte aligned: JavaScript can overlay
//! `Float64Array`, `Float32Array` or `Uint32Array` views at will. Nothing is copied on the
//! calculation path — both sides read and write the same memory. A reservation may grow linear
//! memory and invalidate every view: that is the only moment it happens, and the JavaScript loader
//! rebuilds its views there and nowhere else.
//!
//! The batches (`trillion3d_math::geometry::box_transform::box_transform_batch`,
//! `trillion3d_math::matrix::multiply_matrix4_batch`) give the bits of their JavaScript
//! counterparts in `packages/math/` (`boxTransform`, `multiplyMatrix4`), term by term, parentheses
//! included. Equality is structural, not hoped for. WebAssembly has no fused multiply-add
//! instruction: neither the base set nor `simd128` carries one, and `relaxed-simd`, the only
//! extension that has one, is refused then verified by `scripts/build/build-wasm.ts`. Its f64 arithmetic
//! is IEEE-754, correctly rounded, exactly that of JavaScript numbers. And rustc never enables
//! floating-point reassociation: it has no equivalent of `-ffast-math`, so `lto`, `opt-level` and
//! automatic vectorisation can only reorder independent lanes, never reassociate a sum.
//! JavaScript's `Math.min`, `Math.max` and `Math.hypot` are those of `trillion3d_math::scalar::js`.

use trillion3d_math::geometry::box_transform::{box_transform_batch, BOX_VALUES};
use trillion3d_math::matrix::{multiply_matrix4_batch, MATRIX_VALUES};

/// Version of this ABI's contract. The loader refuses a module that does not return the one it
/// expects; the committed module answers the one written here (`scripts/build/kernels-pin.test.ts`).
pub(crate) const CONTRACT: u32 = 2;
/// Bytes of an `f64`: the buffer is counted in words of this size.
const WORD: usize = 8;
/// Ceiling of a reservation, in bytes. Beyond it, the request is refused rather than honoured with
/// linear memory the host could no longer return: an engine calculation batch does not weigh a
/// gigabyte, and a size like that comes from a wrong count, not from a scene.
const MAX_BYTES: usize = 1 << 30;

/// Hands `values` to the caller as an offset in linear memory.
fn leak<T>(values: Vec<T>) -> u32 {
    Box::into_raw(values.into_boxed_slice()) as *mut T as u32
}

/// Releases an allocation made by `leak`: a sliced box's capacity equals its length.
unsafe fn release<T>(offset: u32, len: usize) {
    if offset != 0 {
        drop(Vec::from_raw_parts(offset as *mut T, len, len));
    }
}

/// The `count` values of `T` at byte `offset` of linear memory: how every export reads its
/// arguments.
///
/// # Safety
/// The range must lie in a live `arena_alloc` reservation, aligned for `T`.
pub unsafe fn view<'a, T>(offset: u32, count: usize) -> &'a [T] {
    core::slice::from_raw_parts(offset as *const T, count)
}

/// `view`, none when `count` is 0 whatever `offset` holds.
///
/// # Safety
/// As `view` when `count` is not 0.
pub unsafe fn view_or_empty<'a, T>(offset: u32, count: usize) -> &'a [T] {
    match count {
        0 => &[],
        _ => view(offset, count),
    }
}

/// `view` to write: how every export writes its answer.
///
/// # Safety
/// As `view`, and no other view of the range may be alive.
pub unsafe fn view_mut<'a, T>(offset: u32, count: usize) -> &'a mut [T] {
    core::slice::from_raw_parts_mut(offset as *mut T, count)
}

/// The contract version this module honours.
#[no_mangle]
pub extern "C" fn math_contract() -> u32 {
    CONTRACT
}

/// 1 if the module was compiled with `simd128`, 0 otherwise. The bits do not change with it:
/// vectorising independent f64 lanes is correctly rounded lane by lane, like the scalar, and
/// WebAssembly has no fused instruction that could change the rounding.
#[no_mangle]
pub extern "C" fn math_simd() -> u32 {
    u32::from(cfg!(target_feature = "simd128"))
}

/// Reserves `bytes` zeroed bytes, eight-byte aligned. Returns 0 if the size is absurd.
#[no_mangle]
pub extern "C" fn arena_alloc(bytes: usize) -> u32 {
    if bytes == 0 || bytes > MAX_BYTES {
        return 0;
    }
    leak(vec![0f64; bytes.div_ceil(WORD)])
}

/// Releases an `arena_alloc` reservation.
///
/// # Safety
/// `offset` must come from `arena_alloc` with this same `bytes`, and must not already have been released.
#[no_mangle]
pub unsafe extern "C" fn arena_free(offset: u32, bytes: usize) {
    release::<f64>(offset, bytes.div_ceil(WORD));
}

/// `n` boxes transformed by `n` matrices. The three offsets are bytes, eight-byte aligned.
///
/// # Safety
/// The three ranges must fit in live `arena_alloc` reservations, be disjoint, and hold
/// `6 · n`, `6 · n` and `16 · n` floats respectively.
#[no_mangle]
pub unsafe extern "C" fn math_box_transform_batch(out: u32, boxes: u32, mats: u32, n: usize) {
    box_transform_batch(
        view_mut(out, n * BOX_VALUES),
        view(boxes, n * BOX_VALUES),
        view(mats, n * MATRIX_VALUES),
        n,
    );
}

/// `n` products `out[i] = a[i] · b[i]`. The three offsets are bytes, eight-byte aligned.
///
/// # Safety
/// The three ranges must fit in live `arena_alloc` reservations, be disjoint, and each hold
/// `16 · n` floats.
#[no_mangle]
pub unsafe extern "C" fn math_multiply_matrix4_batch(out: u32, a: u32, b: u32, n: usize) {
    let values = n * MATRIX_VALUES;
    multiply_matrix4_batch(view_mut(out, values), view(a, values), view(b, values), n);
}
