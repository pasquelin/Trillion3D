//! The run-time cut's entry in the browser's kernels (`kernels.wasm`, which holds the page codec's
//! entries beside it): the triangles of one request block (`read_request`, the block the page
//! encoder reads) cut as the compiler cuts them (`runtime::cut`), the whole cut handed back as one
//! held answer (`hold`), little-endian, its sections in this order:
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
//! 9. the culling hierarchy, `CULLING_STRIDE` doubles a node (`CullingNode::flat`).
use crate::runtime::{cut, CutPage, Drawn};
use trillion3d_page_codec::wasm::encode::{read_request, refuse, Request};
use trillion3d_page_codec::wasm::held::hold;
use trillion3d_page_codec::wasm::math::view_mut;

/// The cut keeps its source order (`runtime::Drawn::ordered`).
pub const CUT_ORDERED: u32 = 1;
/// The cut builds the coarser levels of a static surface (`runtime::Drawn::levels`).
pub const CUT_LEVELS: u32 = 2;
/// The layout of the answer, raised by every change of it.
pub const CUT_VERSION: u32 = 1;
/// Words of the answer's header (`header`).
pub const CUT_HEADER_WORDS: usize = 8;
/// Words of a page (`page`).
pub const CUT_PAGE_WORDS: usize = 12;
/// Words of a group (`group`).
pub const CUT_GROUP_WORDS: usize = 5;
/// Doubles of a page (`page_floats`).
pub const CUT_PAGE_FLOATS: usize = 16;
/// Doubles of a group (`group_floats`).
pub const CUT_GROUP_FLOATS: usize = 5;

/// The header's words: the version, then the count of each section.
pub mod header {
    pub const VERSION: usize = 0;
    pub const PAGES: usize = 1;
    pub const GROUPS: usize = 2;
    pub const NODES: usize = 3;
    pub const LISTS: usize = 4;
    pub const CORNERS: usize = 5;
    pub const GEOMETRY: usize = 6;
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

/// Cuts the triangles `request` describes under `flags` (`CUT_ORDERED`, `CUT_LEVELS`). Returns 0,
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
        ..
    } = read_request(request);
    let drawn = Drawn {
        indices,
        positions,
        attributes: &attributes,
        deformation: &deformation,
        ordered: flags & CUT_ORDERED != 0,
        levels: flags & CUT_LEVELS != 0,
    };
    match cut(&drawn) {
        Ok(cut) => {
            let answer = answer(&cut);
            view_mut::<u32>(meta, 1)[0] = answer.len() as u32;
            hold(answer);
            0
        }
        Err(refusal) => refuse(meta, refusal.code),
    }
}

/// The answer of `cut`, laid as the module's documentation says.
fn answer(cut: &crate::runtime::Cut) -> Vec<u8> {
    let (pages, groups) = (&cut.pages, &cut.groups);
    let mut head = [0u32; CUT_HEADER_WORDS];
    head[header::VERSION] = CUT_VERSION;
    head[header::PAGES] = pages.len() as u32;
    head[header::GROUPS] = groups.len() as u32;
    head[header::NODES] = cut.culling.len() as u32;
    head[header::LISTS] = groups
        .iter()
        .map(|g| g.children.len() + g.outputs.len())
        .sum::<usize>() as u32;
    head[header::CORNERS] = pages.iter().map(|p| p.cluster.indices.len()).sum::<usize>() as u32;
    head[header::GEOMETRY] = pages.iter().map(|p| p.page.bytes.len()).sum::<usize>() as u32;
    let mut out = Words(Vec::new());
    out.u32s(head);
    let (mut corner, mut byte) = (0, 0);
    for CutPage {
        cluster,
        page,
        start,
    } in pages
    {
        let mut words = [0u32; CUT_PAGE_WORDS];
        words[page::CORNER_COUNT] = cluster.indices.len() as u32;
        words[page::CORNER_FIRST] = corner;
        words[page::GEOMETRY_OFFSET] = byte;
        words[page::GEOMETRY_BYTES] = page.bytes.len() as u32;
        words[page::START] = *start;
        words[page::VERTEX_COUNT] = page.header.vertex_count as u32;
        words[page::FLAGS] = page.header.flags;
        words[page::DECODED_BYTES] = page.header.decoded_bytes() as u32;
        words[page::RESIDENT_BYTES] = page.header.resident_bytes() as u32;
        words[page::LEVEL] = cluster.level as u32;
        words[page::GROUP] = cluster.group.map_or(NONE, |g| g as u32);
        words[page::SOURCE] = cluster.source.map_or(NONE, |g| g as u32);
        out.u32s(words);
        corner += cluster.indices.len() as u32;
        byte += page.bytes.len() as u32;
    }
    let mut list = 0;
    for reduction in groups {
        let mut words = [0u32; CUT_GROUP_WORDS];
        words[group::LEVEL] = reduction.level as u32;
        words[group::CHILDREN_FIRST] = list;
        words[group::CHILDREN_COUNT] = reduction.children.len() as u32;
        words[group::OUTPUTS_FIRST] = list + reduction.children.len() as u32;
        words[group::OUTPUTS_COUNT] = reduction.outputs.len() as u32;
        out.u32s(words);
        list += (reduction.children.len() + reduction.outputs.len()) as u32;
    }
    for reduction in groups {
        out.u32s((reduction.children.iter().chain(&reduction.outputs)).map(|&c| c as u32));
    }
    for page in pages {
        out.u32s(page.cluster.indices.iter().copied());
    }
    out.align8();
    for page in pages {
        out.0.extend_from_slice(&page.page.bytes);
    }
    out.align8();
    for CutPage { cluster, page, .. } in pages {
        let mut floats = [0f64; CUT_PAGE_FLOATS];
        let [low, high] = page.bounds;
        floats[page_floats::LOD_ERROR] = cluster.lod_error;
        floats[page_floats::PARENT_ERROR] = cluster.parent_error;
        for axis in 0..3 {
            floats[page_floats::MIN + axis] = f64::from(low[axis]);
            floats[page_floats::MAX + axis] = f64::from(high[axis]);
        }
        floats[page_floats::SPHERE..page_floats::SPHERE + 4].copy_from_slice(&cluster.sphere);
        floats[page_floats::PARENT_SPHERE..page_floats::PARENT_SPHERE + 4]
            .copy_from_slice(&cluster.parent_sphere);
        out.f64s(floats);
    }
    for reduction in groups {
        let mut floats = [0f64; CUT_GROUP_FLOATS];
        floats[group_floats::ERROR] = reduction.error;
        floats[group_floats::SPHERE..group_floats::SPHERE + 4].copy_from_slice(&reduction.sphere);
        out.f64s(floats);
    }
    for node in &cut.culling {
        out.f64s(node.flat());
    }
    out.0
}

/// An answer being laid, little-endian.
struct Words(Vec<u8>);
impl Words {
    /// Appends `values`, each as its little-endian bytes (`bytes`).
    fn put<T, const N: usize>(
        &mut self,
        values: impl IntoIterator<Item = T>,
        bytes: fn(T) -> [u8; N],
    ) {
        self.0.extend(values.into_iter().flat_map(bytes));
    }
    fn u32s(&mut self, values: impl IntoIterator<Item = u32>) {
        self.put(values, u32::to_le_bytes);
    }
    fn f64s(&mut self, values: impl IntoIterator<Item = f64>) {
        self.put(values, f64::to_le_bytes);
    }
    fn align8(&mut self) {
        let padded = self.0.len().next_multiple_of(8);
        self.0.resize(padded, 0);
    }
}
