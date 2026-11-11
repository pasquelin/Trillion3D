//! The materials the job draws by a graph (`compiler/args/graphs.rs`), as the bakes read them: each
//! one's compile the runtime draws its surface by — the transparent pass's where its glTF material
//! blends, the opaque passes' otherwise —, its entry in the bake's program, the words of its values
//! and its texture slots — each image's chain decoded once for the graphs (`images::decode`) —,
//! and its surface's cut as the runtime cuts it (`graph_cut`), which the bake's record of the
//! surface holds in place of its glTF material's (`gpu/surfaces.rs`); and the program of every
//! graph the library reads (`GraphProgram`): each compile's WGSL once, then the dispatch of the
//! bake to each one's entry (`bake_graph`, `gpu/graph.wgsl`).
//!
//! A graph is first compiled on the device in the program it joins (`compiles`): one that does not
//! compile is left out of the program, its material baked as its glTF holds it, as is one the host
//! refused; the library keeps the materials it left out, each with the device's reason, which the
//! stage tells (`hlod/chain/graphs.rs`), how many graphs it read and how many of those it compiled
//! on the device — refused or not —, a graph known from an earlier compile costing none.
use super::Library;
use crate::compiler::args::graphs::{GraphBake, GraphVariant};
use crate::compiler::args::name_match::name_of;
use crate::hlod::flatten::gpu::{Checked, Passes};
use crate::shared_math::abi::DEFAULT_OPACITY_MASK_CLIP;
use crate::texture::cut::Cut;
use crate::texture::AtlasKind;
use crate::trace::surface::material::{Surface, Texels};
use images::{decode, kind, Read};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
mod images;

/// A texture slot of a surface drawn by a graph: its chain — none where its image does not decode,
/// read white as the engine draws such a texture —, its wraps (`u` in the first two bits, `v` in
/// the next two) and its UV transform, by columns (`GraphTexture::transform`).
pub(crate) struct GraphSlot {
    pub texels: Option<Arc<Texels>>,
    pub wraps: u32,
    pub transform: [f32; 6],
}

/// A surface drawn by a graph, as the bake reads it: its entry's rank in the program, from one
/// (`bake_graph`'s cases), the words of its values, its texture slots, whether its look needs the
/// mesh wearing it, which a merged atlas then bakes it on (`merge/flat/ground.rs`'s `reads_mesh`),
/// and its cut (`graph_cut`): the bake's alone, the surface keeping its glTF material's for every
/// other reader — the CPU's walks, a voxel layer — as they read no graph.
pub(crate) struct GraphSurface {
    pub entry: u32,
    pub values: Vec<u32>,
    pub slots: Vec<GraphSlot>,
    pub mesh: bool,
    pub cut: Option<Cut>,
}

/// The program of a library's graphs: its WGSL, the key the device keeps its passes under, and
/// its passes once a bake asked for them, made once for the library — the device's reason where
/// they do not compile, every surface then baked as its glTF material holds it
/// (`gpu::graph_passes`).
pub(crate) struct GraphProgram {
    pub text: String,
    pub key: String,
    pub passes: OnceLock<Result<Arc<Passes>, String>>,
}

/// What a library reads of its graphs: its surfaces drawn by one, by material, the program, the
/// chains their textures read that no texture of the source shares, the materials whose graph does
/// not compile on the device (`compiles`), each with the device's reason, how many graphs it read
/// and how many of those it compiled on the device, refused or not.
#[derive(Default)]
pub(super) struct Graphs {
    pub surfaces: BTreeMap<Option<u64>, Arc<GraphSurface>>,
    pub program: Option<GraphProgram>,
    pub chains: Vec<Arc<Texels>>,
    pub left_out: BTreeMap<u64, String>,
    pub counted: [usize; 2],
}

/// The dispatch of the bake to the entries `entries`, each by its rank from one — its outputs
/// (`bake_graph`), and its mask alone (`bake_graph_mask`, the entry's `_mask` function) —; the
/// outputs' fallbacks for any other (`bakeDefault`); and whether a surface is drawn by a graph
/// (`is_graph`: its graph record names an entry). A program reading no graph holds none of it
/// (`gpu/no_graph.wgsl`).
fn dispatch(entries: &[&str]) -> String {
    let switch = |(function, out): (&str, &str), suffix: &str, fallback: &str| {
        let mut text = format!(
            "fn {function}(entry: u32, here: BakePoint, right: BakePoint, below: BakePoint, \
             at: u32) -> {out} {{\n    switch entry {{\n"
        );
        for (rank, name) in entries.iter().enumerate() {
            text += &format!(
                "        case {}u: {{\n            return {name}{suffix}(here, right, below, at);\n        }}\n",
                rank + 1
            );
        }
        text + &format!("        default: {{}}\n    }}\n    return {fallback};\n}}\n")
    };
    let test =
        "fn is_graph(s: u32) -> bool {\n    return materials[s + SURFACE_GRAPH].x != 0u;\n}\n";
    let shade = switch(("bake_graph", "BakeShade"), "", "bakeDefault()");
    let mask = switch(
        ("bake_graph_mask", "f32"),
        "_mask",
        "bakeDefault().opacityMask",
    );
    format!("{test}{shade}{mask}")
}

/// What the device finds of `variant`, the compile of a graph a surface is drawn by, in the program
/// it joins: the bake's whole program (`gpu::source`) holding its code and a dispatch to it alone,
/// each pass made as a bake makes it (`Device::check`) — a program that compiled known by the
/// digest of its graphs' part, the very text of a library reading that graph alone —; a device
/// that does not open is the job's failure, as any bake's.
fn compiles(variant: &GraphVariant) -> crate::Result<Checked> {
    let text = format!("{}\n{}", variant.code, dispatch(&[variant.entry.as_str()]));
    let key = crate::hash(text.as_bytes());
    let device = crate::hlod::flatten::gpu::device()?;
    Ok(device.check(&key, || super::super::gpu::source(Some(&text))))
}

/// The cut of a surface drawn by a graph wiring a mask or not (`masked`), its material naming the
/// clip value `clip` or none (`opacityMaskClipValue`), its glTF material's `surface`, as the
/// runtime cuts it (`surfaceProgram.ts`'s `blendOf`, `maskProgram.ts`'s `maskClipValue`) and as
/// Unreal bakes a masked material at its own clip value: one the opaque passes draw — neither
/// blended nor transmitting — is masked where its graph wires a mask, at `clip` where the material
/// names one, else at its glTF cutoff where it names one above zero, else at
/// `DEFAULT_OPACITY_MASK_CLIP`, its mask alone read; any other is not cut, whatever its glTF says.
fn graph_cut(surface: &Surface, (masked, clip): (bool, Option<f32>)) -> Option<Cut> {
    let opaque = !surface.blend && surface.transmission <= 0.0;
    (opaque && masked).then(|| {
        let cutoff = surface.cut.map(|(cutoff, _)| cutoff).filter(|&c| c > 0.0);
        let clip = clip.or(cutoff).unwrap_or(DEFAULT_OPACITY_MASK_CLIP as f32);
        (clip, 1.0)
    })
}

impl Graphs {
    /// The graphs of `materials` of the source `(g, _, root)`, each material by its name among the
    /// job `o`'s (`MaterialOptions::graph`), whose glTF surfaces are `surfaces`: each one's compile
    /// its surface is drawn by, its images decoded within the job's allowance less `reserved` —
    /// those a texture of the source reads as stored taken from what `shared` gives, asked only
    /// where a graph reads an image —; each compile's WGSL once in the program, in the order the
    /// materials first name it. A graph left out (`compiles`) is not read: its material bakes as
    /// its glTF holds it.
    pub(super) fn of(
        (g, _, root): (&Value, &[u8], &Path),
        (materials, surfaces): (&BTreeSet<Option<u64>>, &BTreeMap<Option<u64>, Surface>),
        (o, reserved): (&crate::Options, usize),
        shared: &dyn Fn() -> BTreeMap<(PathBuf, AtlasKind), Arc<Texels>>,
    ) -> crate::Result<Self> {
        let options = o.materials()?;
        let (mut left_out, mut counted) = (BTreeMap::new(), [0; 2]);
        let mut worn: Vec<(Option<u64>, &GraphVariant, Option<Cut>)> = Vec::new();
        for &id in materials {
            let material = id.and_then(|id| g.pointer(&format!("/materials/{id}")));
            let Some(graph) = name_of(material).and_then(|name| options.graph(name)) else {
                continue;
            };
            let (Some(surface), GraphBake::Baked { masked, clip, .. }) =
                (surfaces.get(&id), &**graph)
            else {
                continue;
            };
            let variant = graph.variant(surface.blend).expect("a baked graph");
            counted[0] += 1;
            match compiles(variant)? {
                Checked::Known => {}
                Checked::Compiled => counted[1] += 1,
                Checked::Refused(reason) => {
                    counted[1] += 1;
                    left_out.extend(id.map(|id| (id, reason)));
                    continue;
                }
            }
            worn.push((id, variant, graph_cut(surface, (*masked, *clip))));
        }
        let mut images: Vec<Read> = Vec::new();
        for texture in worn.iter().flat_map(|(_, variant, _)| &variant.textures) {
            let image = (texture.image.clone(), kind(texture.srgb), texture.flip);
            if !images.contains(&image) {
                images.push(image);
            }
        }
        let shared = match images.is_empty() {
            true => BTreeMap::new(),
            false => shared(),
        };
        let chains = decode(&images, (root, o, reserved), &shared)?;
        let (mut entries, mut text) = (Vec::<&str>::new(), String::new());
        let mut out = BTreeMap::new();
        for (id, variant, cut) in worn {
            let rank = entries.iter().position(|known| *known == variant.entry);
            let rank = rank.unwrap_or_else(|| {
                entries.push(&variant.entry);
                text += &variant.code;
                text.push('\n');
                entries.len() - 1
            });
            let slots = (variant.textures.iter())
                .map(|t| {
                    let image = (t.image.clone(), kind(t.srgb), t.flip);
                    let at = images.iter().position(|known| *known == image);
                    GraphSlot {
                        texels: at.and_then(|at| chains[at].clone()),
                        wraps: t.wraps[0] | t.wraps[1] << 2,
                        transform: t.transform,
                    }
                })
                .collect();
            let surface = GraphSurface {
                entry: rank as u32 + 1,
                values: variant.values.clone(),
                slots,
                mesh: variant.mesh,
                cut,
            };
            out.insert(id, Arc::new(surface));
        }
        let program = (!entries.is_empty()).then(|| {
            text += &dispatch(&entries);
            let key = crate::hash(text.as_bytes());
            let passes = OnceLock::new();
            GraphProgram { text, key, passes }
        });
        // The chains a texture of the source holds are the library's already.
        let held: BTreeSet<usize> = shared.values().map(|c| Arc::as_ptr(c) as usize).collect();
        let chains = (chains.into_iter().flatten())
            .filter(|chain| !held.contains(&(Arc::as_ptr(chain) as usize)))
            .collect();
        Ok(Self {
            surfaces: out,
            program,
            chains,
            left_out,
            counted,
        })
    }
}

impl Library {
    /// The graph material `id` is drawn by, none for a material drawn as its glTF holds it.
    pub(crate) fn graph(&self, id: Option<u64>) -> Option<Arc<GraphSurface>> {
        self.graphs.get(&id).cloned()
    }

    /// The program of the library's graphs, none where no material it reads is drawn by one.
    pub(crate) fn graph_program(&self) -> Option<&GraphProgram> {
        self.program.as_ref()
    }

    /// Why the program of the library's graphs did not compile (`gpu::graph_passes`), the device's
    /// reason; none where it compiled or no bake asked for it yet. Every surface then bakes as its
    /// glTF material holds it.
    fn fell_back(&self) -> Option<&str> {
        let passes = self.program.as_ref()?.passes.get()?;
        passes.as_ref().err().map(String::as_str)
    }

    /// Whether the graph drawing material `material` was left out of the bakes: its code refused
    /// on the device alone (`compiles`), or the program of every graph the library reads.
    pub(crate) fn left_out(&self, material: Option<u64>) -> bool {
        material.is_some_and(|id| self.graphs_left_out.contains_key(&id))
            || (self.fell_back().is_some() && self.graphs.contains_key(&material))
    }

    /// The materials, by glTF rank, whose graph the library left out (`left_out`), each with the
    /// device's reason, how many graphs it read and how many of them it compiled on the device,
    /// refused or not (`Device::check`).
    pub(crate) fn graphs_told(&self) -> (BTreeMap<u64, String>, [usize; 2]) {
        let mut left_out = self.graphs_left_out.clone();
        if let Some(reason) = self.fell_back() {
            let every = format!("in the program of every graph of the job, {reason}");
            left_out.extend(self.graphs.keys().flatten().map(|&id| (id, every.clone())));
        }
        (left_out, self.graphs_counted)
    }
}

#[cfg(test)]
mod tests;
