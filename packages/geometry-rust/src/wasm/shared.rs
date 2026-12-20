//! The entries of a cut shared by the page workers (`runtime::SharedCut`): each worker begins its
//! own over the same request (`cut_share_begin`, with its levels or in one level), which hands
//! back a handle, then plans every level (`cut_share_plan`), reduces the groups it is given
//! (`cut_share_reduce`, the reductions' bytes held), takes every group's (`cut_share_take`) and,
//! on the one that answers, finishes the cut (`cut_share_finish`, the answer `runtime_cut` holds);
//! `cut_share_drop` lets a handle go unfinished. A handle is the cut's address in linear memory, never 0.
use super::{answer, held, CUT_LEVELS};
use crate::runtime::SharedCut;
use trillion3d_page_codec::wasm::encode::{read_request, refuse, Request};
use trillion3d_page_codec::wasm::math::{view, view_mut};

/// The shared cut `handle` names.
///
/// # Safety
/// `handle` must be one `cut_share_begin` wrote and no `cut_share_finish` nor `cut_share_drop`
/// took.
unsafe fn shared<'a>(handle: u32) -> &'a mut SharedCut {
    &mut *(handle as *mut SharedCut)
}

/// Begins the share of this thread of the cut `request` describes under `flags` — a static
/// surface, which `runtime_cut` cuts with its levels under `CUT_LEVELS`, in one level otherwise —:
/// its source copied and read, its level 0 cut where it has levels, its spatial parts split where
/// it has none. Returns 0, `meta` holding the handle; or 1 with the refusal's code in `meta`.
///
/// # Safety
/// As `runtime_cut`.
#[no_mangle]
pub unsafe extern "C" fn cut_share_begin(request: u32, flags: u32, meta: u32) -> u32 {
    let Request {
        indices,
        positions,
        attributes,
        ..
    } = read_request(request);
    let levels = flags & CUT_LEVELS != 0;
    match SharedCut::begin(indices, positions.to_vec(), attributes, levels) {
        Ok(cut) => {
            view_mut::<u32>(meta, 1)[0] = Box::into_raw(Box::new(cut)) as u32;
            0
        }
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Plans the next level of `handle`'s cut: its group count, 0 once every level is built.
///
/// # Safety
/// As `shared`.
#[no_mangle]
pub unsafe extern "C" fn cut_share_plan(handle: u32) -> u32 {
    shared(handle).plan().map_or(0, |count| count as u32)
}

/// Reduces the `count` groups of the planned level whose ranks lie at `groups`: 0, the bytes
/// held and `meta` holding their length; or 1 with the refusal's code in `meta`.
///
/// # Safety
/// As `shared`; `groups` must lie in a live reservation of `count` words, `meta` in one of
/// `META_WORDS` words.
#[no_mangle]
pub unsafe extern "C" fn cut_share_reduce(handle: u32, groups: u32, count: u32, meta: u32) -> u32 {
    let slots: Vec<usize> = (view::<u32>(groups, count as usize).iter())
        .map(|&g| g as usize)
        .collect();
    match shared(handle).reduce(&slots) {
        Ok(written) => held(meta, written),
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Takes the reductions of every group of the planned level, the `length` bytes at `written` in
/// the groups' order: 0; or 1 with the refusal's code in `meta`.
///
/// # Safety
/// As `shared`; `written` must lie in a live reservation of `length` bytes.
#[no_mangle]
pub unsafe extern "C" fn cut_share_take(handle: u32, written: u32, length: u32, meta: u32) -> u32 {
    match shared(handle).take(view::<u8>(written, length as usize)) {
        Ok(()) => 0,
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Finishes `handle`'s cut once every level is built and lets the handle go: returns as
/// `runtime_cut` does.
///
/// # Safety
/// As `shared`; the handle is not used again.
#[no_mangle]
pub unsafe extern "C" fn cut_share_finish(handle: u32, meta: u32) -> u32 {
    let cut = Box::from_raw(handle as *mut SharedCut);
    match cut.finish() {
        Ok(cut) => held(meta, answer(&cut, &[], None)),
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Lets `handle`'s cut go unfinished.
///
/// # Safety
/// As `shared`; the handle is not used again.
#[no_mangle]
pub unsafe extern "C" fn cut_share_drop(handle: u32) {
    drop(Box::from_raw(handle as *mut SharedCut));
}
