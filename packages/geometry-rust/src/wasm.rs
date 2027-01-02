//! The run-time cut's entries in the browser's kernels (`kernels.wasm`, which holds the page codec's
//! entries beside them): the triangles of one request block (`read_request`, the block the page
//! encoder reads) cut as the compiler cuts them (`runtime::cut`), or the placements of the parts
//! whose roots it holds assembled (`runtime::assemble`), the whole cut handed back as one held
//! answer (`hold`, `answer.rs`), little-endian, its sections in this order:
//!
//! 1. the header, `CUT_HEADER_WORDS` words (`header`);
//! 2. a page's words, `CUT_PAGE_WORDS` each (`page`);
//! 3. a group's words, `CUT_GROUP_WORDS` each (`group`);
//! 4. the groups' cluster lists, every group's children then its outputs;
//! 5. the pages' corners;
//! 6. the pages' geometry, from a multiple of 8;
//! 7. a page's doubles, `CUT_PAGE_FLOATS` each (`page_floats`): its replacement error infinite on a
//!    root;
//! 8. a group's doubles, `CUT_GROUP_FLOATS` each (`group_floats`);
//! 9. the culling hierarchy, `CULLING_STRIDE` doubles a node (`CullingNode::flat`);
//! 10. an assembly's parents, `CUT_PARENT_FLOATS` doubles a placement, in its order: the error and
//!     the ball of the group that replaces its root in its part's space, a radius of 0 for none;
//! 11. the reach of its deformation (`runtime::Reach`): each joint's ball, four doubles —
//!     `header::BALLS` of them —, then each morph target's radius, a double — `header::TARGETS` —,
//!     then the box `lo.xyz, hi.xyz` of the vertices no joint moves, `header::STILL` doubles: six,
//!     or none where every vertex has a weight;
//! 12. a level cut's roots (`RootCover`): `CUT_COVER_FLOATS` doubles — their error, then their
//!     ball —, the count of their attribute columns and each one's flag and width, their
//!     positions, their corners, then each column over their vertices.
use crate::runtime::{assemble, cut, Drawn, Part};
use crate::Mat4;
use answer::answer;
use trillion3d_page_codec::wasm::encode::{read_request, refuse, Request};
use trillion3d_page_codec::wasm::held::hold;
use trillion3d_page_codec::wasm::math::{view, view_mut};

mod answer;
mod shared;

/// The cut keeps its source order (`runtime::Drawn::ordered`).
pub const CUT_ORDERED: u32 = 1;
/// The cut builds the coarser levels of a static surface (`runtime::Drawn::levels`).
pub const CUT_LEVELS: u32 = 2;
/// Those levels are the quick ones (`runtime::Drawn::quick`).
pub const CUT_QUICK: u32 = 4;
/// The layout of the answer, raised by every change of it.
pub const CUT_VERSION: u32 = 5;
/// Words of the answer's header (`header`).
pub const CUT_HEADER_WORDS: usize = 15;
/// Words of a page (`page`).
pub const CUT_PAGE_WORDS: usize = 12;
/// Words of a group (`group`).
pub const CUT_GROUP_WORDS: usize = 5;
/// Doubles of a page (`page_floats`).
pub const CUT_PAGE_FLOATS: usize = 16;
/// Doubles of a group (`group_floats`).
pub const CUT_GROUP_FLOATS: usize = 5;
/// Doubles of an assembly's placement's parent: its error, then its ball.
pub const CUT_PARENT_FLOATS: usize = 5;
/// Doubles of a level cut's roots, before their arrays: their error, then their ball.
pub const CUT_COVER_FLOATS: usize = 5;
/// Doubles of an assembly's part: the first and the count of its corners and of its vertices among
/// the request's, the error its roots were made at, then their ball.
pub const CUT_PART_FLOATS: usize = 9;
/// Doubles of an assembly's placement: its part's rank, then its column-major matrix.
pub const CUT_INSTANCE_FLOATS: usize = 17;

/// The header's words: the version, then the count of each section; then the weights the request's
/// skin named on joints it does not have, left out (`Request::unknown`): the highest such joint
/// plus one — 0 for none — and how many weights went.
pub mod header {
    pub const VERSION: usize = 0;
    pub const PAGES: usize = 1;
    pub const GROUPS: usize = 2;
    pub const NODES: usize = 3;
    pub const LISTS: usize = 4;
    pub const CORNERS: usize = 5;
    pub const GEOMETRY: usize = 6;
    pub const PARENTS: usize = 7;
    pub const COVER_VERTICES: usize = 8;
    pub const COVER_CORNERS: usize = 9;
    pub const BALLS: usize = 10;
    pub const TARGETS: usize = 11;
    pub const STILL: usize = 12;
    pub const UNKNOWN_JOINT: usize = 13;
    pub const UNKNOWN_WEIGHTS: usize = 14;
}

/// A page's words: its corners, its geometry, its first corner in its draw order, its header's
/// counts, its level and its groups (`NONE` for none).
pub mod page {
    pub const CORNER_COUNT: usize = 0;
    pub const CORNER_FIRST: usize = 1;
    pub const GEOMETRY_OFFSET: usize = 2;
    pub const GEOMETRY_BYTES: usize = 3;
    pub const START: usize = 4;
    pub const VERTEX_COUNT: usize = 5;
    pub const FLAGS: usize = 6;
    pub const DECODED_BYTES: usize = 7;
    pub const RESIDENT_BYTES: usize = 8;
    pub const LEVEL: usize = 9;
    pub const GROUP: usize = 10;
    pub const SOURCE: usize = 11;
}

/// A page's doubles: its errors, its box's corners (three each) and its balls (four each).
pub mod page_floats {
    pub const LOD_ERROR: usize = 0;
    pub const PARENT_ERROR: usize = 1;
    pub const MIN: usize = 2;
    pub const MAX: usize = 5;
    pub const SPHERE: usize = 8;
    pub const PARENT_SPHERE: usize = 12;
}

/// A group's words: its level, then its children and its outputs in the cluster lists.
pub mod group {
    pub const LEVEL: usize = 0;
    pub const CHILDREN_FIRST: usize = 1;
    pub const CHILDREN_COUNT: usize = 2;
    pub const OUTPUTS_FIRST: usize = 3;
    pub const OUTPUTS_COUNT: usize = 4;
}

/// A group's doubles: its error, then its ball.
pub mod group_floats {
    pub const ERROR: usize = 0;
    pub const SPHERE: usize = 1;
}

/// No group: a root's replacement, a level-0 cluster's maker.
pub const NONE: u32 = u32::MAX;

/// The layout of the answer this module writes (`CUT_VERSION`), which the loader compares with the
/// one it reads when the engine is made (`sdk-browser/src/geometry/decode/batchState.ts`,
/// `contracted`): a module of another layout is refused by name once, never misread mesh by mesh.
#[no_mangle]
pub extern "C" fn cut_version() -> u32 {
    CUT_VERSION
}

/// Cuts the triangles `request` describes under `flags` (`CUT_ORDERED`, `CUT_LEVELS`, `CUT_QUICK`). Returns 0,
/// the answer held and `meta` holding its length; or 1 with the refusal's code in `meta`.
///
/// # Safety
/// `request` must lie in a live `arena_alloc` reservation of `REQUEST_WORDS` words naming arrays in
/// live reservations, and `meta` in one of `META_WORDS` words.
#[no_mangle]
pub unsafe extern "C" fn runtime_cut(request: u32, flags: u32, meta: u32) -> u32 {
    let Request {
        indices,
        positions,
        attributes,
        deformation,
        unknown,
        ..
    } = read_request(request);
    let drawn = Drawn {
        indices,
        positions,
        attributes: &attributes,
        deformation: &deformation,
        ordered: flags & CUT_ORDERED != 0,
        levels: flags & CUT_LEVELS != 0,
        quick: flags & CUT_QUICK != 0,
    };
    match cut(&drawn) {
        Ok(cut) => held(meta, answer(&cut, &[], unknown.as_ref())),
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Assembles the `instance_count` placements at `instances` (`CUT_INSTANCE_FLOATS` doubles each)
/// over the `part_count` parts at `parts` (`CUT_PART_FLOATS` doubles each), whose roots `request`
/// holds. Returns as `runtime_cut` does, the answer carrying each placement's parent.
///
/// # Safety
/// As `runtime_cut`; `parts` and `instances` must lie in live reservations of those many doubles.
#[no_mangle]
pub unsafe extern "C" fn runtime_assembly(
    request: u32,
    parts: u32,
    part_count: u32,
    instances: u32,
    instance_count: u32,
    meta: u32,
) -> u32 {
    let Request {
        indices,
        positions,
        attributes,
        ..
    } = read_request(request);
    let parts: Vec<Part> = (view::<f64>(parts, part_count as usize * CUT_PART_FLOATS))
        .as_chunks::<CUT_PART_FLOATS>()
        .0
        .iter()
        .map(|p| Part {
            corners: p[0] as usize..(p[0] + p[1]) as usize,
            vertices: p[2] as usize..(p[2] + p[3]) as usize,
            error: p[4],
            sphere: [p[5], p[6], p[7], p[8]],
        })
        .collect();
    let placed: Vec<(usize, Mat4)> =
        (view::<f64>(instances, instance_count as usize * CUT_INSTANCE_FLOATS))
            .as_chunks::<CUT_INSTANCE_FLOATS>()
            .0
            .iter()
            .map(|p| (p[0] as usize, std::array::from_fn(|k| p[1 + k])))
            .collect();
    match assemble((positions, indices, &attributes), &parts, &placed) {
        Ok(assembled) => held(meta, answer(&assembled.cut, &assembled.parents, None)),
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// Holds `answer` for the loader, its length in `meta`: 0.
unsafe fn held(meta: u32, answer: Vec<u8>) -> u32 {
    view_mut::<u32>(meta, 1)[0] = answer.len() as u32;
    hold(answer);
    0
}
