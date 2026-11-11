//! What every HLOD cell's key reads beside its own objects: the job's settings every cell is built
//! under (`Sources::world`), and each material the cells wear or bake, by its glTF rank, as the
//! cells of a layer baking its materials read it (`Sources::materials`) and as those of a layer
//! keeping them do (`Sources::kept`): these read no graph.
use crate::compiler::args::graphs::GraphBake;
use crate::compiler::args::name_match::name_of;
use crate::hlod::flatten::merge::{Classes, MAX_HLOD_ATLAS_BYTES};
use crate::shared_math::abi::MAX_AUTO_HLOD_TEXTURE_SIZE;
use crate::support::digest::Fingerprint;
use crate::texture::binding::{sampler_of, texture_image};
use crate::{Options, Result};
use rayon::prelude::*;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// The graphs of the job a scene's materials are drawn by, by glTF rank.
type Graphs<'o> = BTreeMap<u64, &'o GraphBake>;

/// The fingerprints every cell's key reads beside its objects.
pub(crate) struct Sources {
    /// The job's settings every cell is built under (`world`).
    pub(super) world: [u8; 32],
    /// Each material by its glTF rank — `None` glTF's default (`material`) —, as a cell of a layer
    /// baking its materials reads it.
    materials: BTreeMap<Option<u64>, [u8; 32]>,
    /// Each material as a cell of a layer keeping its materials reads it — with no graph, in its
    /// class among equivalent materials no graph splits —, where the job draws one by a graph:
    /// else as the bakes read it.
    kept: Option<BTreeMap<Option<u64>, [u8; 32]>>,
}

impl Sources {
    /// The fingerprints of the job `o`, its materials `materials` in the source `(g, bin, root)`
    /// — each with its class among equivalent ones (`classes`: a baking layer's, then a keeping
    /// layer's), whether it is a sky material (`sky`) and, for a layer baking its materials, the
    /// graph the job draws it by (`graph_print`) —, each image a material or its graph reads hashed
    /// once, side by side on the caller's pool.
    pub(crate) fn of(
        o: &Options,
        (g, bin, root): (&Value, &[u8], &Path),
        (materials, classes, sky): (&BTreeSet<Option<u64>>, [&Classes; 2], &[bool]),
    ) -> Result<Self> {
        let named: BTreeSet<u64> = (materials.iter().flatten())
            .flat_map(|&id| textures_of(g.pointer(&format!("/materials/{id}"))))
            .filter_map(|texture| texture_image(g.pointer(&format!("/textures/{texture}"))?))
            .collect();
        let images: BTreeMap<u64, Option<String>> = (named.into_par_iter())
            .map(|image| {
                let entry = g.pointer(&format!("/images/{image}"));
                let read = |entry: &Value| {
                    crate::texture::source::with_image_bytes(g, bin, root, entry, |bytes, _| {
                        Ok(crate::hash(bytes))
                    })
                    .ok()
                };
                (image, entry.and_then(read))
            })
            .collect();
        let options = o.materials()?;
        let marks = options.graph_marks(g);
        let graphs: BTreeMap<u64, &GraphBake> = (materials.iter().flatten())
            .filter(|&&id| marks.get(id as usize).is_some_and(|mark| !mark.is_null()))
            .filter_map(|&id| {
                let material = g.pointer(&format!("/materials/{id}"));
                Some((id, &**options.graph(name_of(material)?)?))
            })
            .collect();
        let uris: BTreeSet<&str> = graphs.values().flat_map(|graph| graph.images()).collect();
        let files = crate::texture::source::graph_image_shas(&uris, root);
        let baked = (materials.iter())
            .map(|&id| {
                let graph = graph_print(id, (&marks, &graphs, &files));
                (id, material(g, id, (classes[0], sky), (&images, graph)))
            })
            .collect();
        let kept = (!graphs.is_empty()).then(|| {
            (materials.iter())
                .map(|&id| (id, material(g, id, (classes[1], sky), (&images, None))))
                .collect()
        });
        Ok(Self {
            world: world(o)?,
            materials: baked,
            kept,
        })
    }

    /// Whether a cell of a layer baking its materials reads a material otherwise than one keeping
    /// them: the job draws one by a graph.
    pub(super) fn reads_graphs(&self) -> bool {
        self.kept.is_some()
    }

    /// The fingerprint of material `id` as a cell of a layer baking its materials (`bakes`), or
    /// keeping them, reads it.
    pub(super) fn material(&self, id: &Option<u64>, bakes: bool) -> Option<&[u8; 32]> {
        match (&self.kept, bakes) {
            (Some(kept), false) => kept.get(id),
            _ => self.materials.get(id),
        }
    }
}

/// The job's settings every cell is built under: the block families its images are cooked in,
/// the distance field and the cards an HLOD mesh is given, whether the bakes read the occlusion
/// and anisotropy maps (`Library::new`), and the automatic atlas's ceiling and an atlas's most
/// bytes, which lower a side.
fn world(o: &Options) -> Result<[u8; 32]> {
    let mut print = Fingerprint::default();
    print.size(o.texture_formats.len());
    o.texture_formats.iter().for_each(|f| {
        print.text(f.name());
    });
    let mesh_build = o.mesh_build()?;
    let fields = format!(
        "{:?} {:?}",
        mesh_build.hlod_distance_field(),
        mesh_build.hlod_cards()
    );
    print.text(&fields);
    let extra = (o.hlod.as_ref().ok()).is_some_and(|hlod| {
        (hlod.layers.iter()).any(|l| l.merge_materials && l.merging.maps.reads_extra_textures())
    });
    print.flag(extra);
    print
        .size(MAX_AUTO_HLOD_TEXTURE_SIZE)
        .size(MAX_HLOD_ATLAS_BYTES);
    Ok(print.finish())
}

/// The textures `material` names, wherever in it: each texture reference's `index`, in the order
/// its fields are written.
fn textures_of(material: Option<&Value>) -> Vec<u64> {
    fn walk(value: &Value, into: &mut Vec<u64>) {
        match value {
            Value::Object(fields) => {
                for (name, field) in fields {
                    let index = field.get("index").and_then(Value::as_u64);
                    match index.filter(|_| name.ends_with("Texture")) {
                        Some(texture) => into.push(texture),
                        None => walk(field, into),
                    }
                }
            }
            Value::Array(items) => items.iter().for_each(|item| walk(item, into)),
            _ => {}
        }
    }
    let mut into = Vec::new();
    material.into_iter().for_each(|m| walk(m, &mut into));
    into
}

/// What a cell's bakes read of the graph material `id` is drawn by, where the job names one
/// (`graphs`): its translation as the job wrote it (`marks`, `MaterialOptions::graph_marks`) and
/// the fingerprint of each image it reads (`files`), in the order it names them.
fn graph_print(
    id: Option<u64>,
    (marks, graphs, files): (&[Value], &Graphs, &BTreeMap<String, Option<String>>),
) -> Option<String> {
    let id = id?;
    let graph = graphs.get(&id)?;
    let digests: Vec<Option<&str>> = (graph.images().iter())
        .map(|uri| files.get(*uri)?.as_deref())
        .collect();
    Some(format!("{} {digests:?}", marks.get(id as usize)?))
}

/// Material `id` of `g` as a cell's bakes and its actors read it: its rank — a merged actor wears
/// it by rank —, its document, each texture it names with its sampler, its image's document and
/// the fingerprint of the image's bytes (`images`), its class among equivalent ones, whether it is
/// a sky material, and the graph it is drawn by (`graph_print`), only where it has one: a material
/// without keeps its key.
fn material(
    g: &Value,
    id: Option<u64>,
    (classes, sky): (&Classes, &[bool]),
    (images, graph): (&BTreeMap<u64, Option<String>>, Option<String>),
) -> [u8; 32] {
    let json = |value: Option<&Value>| serde_json::to_string(&value).unwrap_or_default();
    let mut print = Fingerprint::default();
    let document = id.and_then(|id| g.pointer(&format!("/materials/{id}")));
    print.option(id).text(&json(document));
    for texture in textures_of(document) {
        let entry = g.pointer(&format!("/textures/{texture}"));
        print.u64(texture).text(&json(entry));
        print.text(&json(entry.and_then(|entry| sampler_of(g, entry))));
        let image = entry.and_then(texture_image);
        print.option(image);
        print.text(&json(
            image.and_then(|i| g.pointer(&format!("/images/{i}"))),
        ));
        let bytes = image.and_then(|image| images.get(&image)?.as_deref());
        print.text(bytes.unwrap_or_default());
    }
    let class = classes.get(&id).copied();
    print.flag(class.is_some()).option(class.flatten());
    let rank = id.and_then(|id| usize::try_from(id).ok());
    print.flag(rank.is_some_and(|rank| sky.get(rank).copied().unwrap_or(false)));
    if let Some(graph) = graph {
        print.text(&graph);
    }
    print.finish()
}
