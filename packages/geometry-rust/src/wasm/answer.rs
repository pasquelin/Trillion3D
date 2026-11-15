//! The one answer of the run-time cut's entries (`../wasm.rs`), laid section by section.
use super::*;
use crate::dag::assembly::PartParent;
use crate::runtime::{Cut, CutPage};
use trillion3d_page_codec::encode::deformation::UnknownJoints;

/// The answer of `cut`, of an assembly's `parents` and of the weights its request's skin named on
/// joints it does not have (`unknown`), laid as the module's documentation says.
pub(super) fn answer(
    cut: &Cut,
    parents: &[Option<PartParent>],
    unknown: Option<&UnknownJoints>,
) -> Vec<u8> {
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
    head[header::PARENTS] = parents.len() as u32;
    head[header::BALLS] = cut.reach.balls.joints.len() as u32;
    head[header::TARGETS] = cut.reach.targets.len() as u32;
    head[header::STILL] = cut.reach.balls.still.map_or(0, |b| b.len() as u32);
    if let Some(unknown) = unknown {
        head[header::UNKNOWN_JOINT] = unknown.highest + 1;
        head[header::UNKNOWN_WEIGHTS] = unknown.weights as u32;
    }
    if let Some(cover) = &cut.cover {
        head[header::COVER_VERTICES] = (cover.positions.len() / 3) as u32;
        head[header::COVER_CORNERS] = cover.indices.len() as u32;
    }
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
    for parent in parents {
        out.f64s(parent.unwrap_or([0.0; CUT_PARENT_FLOATS]));
    }
    out.f64s(cut.reach.balls.joints.iter().flatten().copied());
    out.f64s(cut.reach.targets.iter().copied());
    out.f64s(cut.reach.balls.still.into_iter().flatten().map(f64::from));
    if let Some(cover) = &cut.cover {
        out.f64s([cover.lod_error].into_iter().chain(cover.sphere));
        out.u32s([cover.carried.len() as u32]);
        out.u32s(cover.carried.iter().flat_map(|c| [c.flag, c.width as u32]));
        out.f32s(cover.positions.iter().copied());
        out.u32s(cover.indices.iter().copied());
        for column in &cover.carried {
            out.f32s(column.values.iter().copied());
        }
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
    fn f32s(&mut self, values: impl IntoIterator<Item = f32>) {
        self.put(values, f32::to_le_bytes);
    }
    fn align8(&mut self) {
        let padded = self.0.len().next_multiple_of(8);
        self.0.resize(padded, 0);
    }
}
