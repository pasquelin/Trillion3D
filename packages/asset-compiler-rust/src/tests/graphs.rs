//! The material graphs the compiler's tests bake, as a job's host translates them: printed from the
//! runtime's own compile into `graphs.json` (`scripts/build/shared-rules/bakeGraph.ts`), so a test
//! bakes the very code a page draws the graph with; and what the bakes' tests share: the images
//! they read (`write`, `tinted`), the library of a scene whose materials the job draws by graphs
//! (`library`), and how far two bakes' texels lie apart (`apart`).
use crate::compiler::args::MaterialOptions;
use crate::hlod::flatten::Library;
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use std::path::Path;

/// An image's side, in texels (`write`).
pub(crate) const SIDE: u32 = 64;

/// The translation of the test graph `name`: `tinted` or `clock`.
pub(crate) fn wire(name: &str) -> Value {
    let all: Value = serde_json::from_str(include_str!("graphs.json")).expect("the test graphs");
    assert!(all[name].is_object(), "no test graph {name}");
    all[name].clone()
}

/// The colour of the image `tinted.png` at `x`, `y`: every texel of its own, so a level's average
/// is not a texel.
pub(crate) fn tinted(x: u32, y: u32) -> [u8; 4] {
    [
        (x * 37 + y * 11) % 256,
        (y * 53 + x * 7) % 256,
        ((x ^ y) * 29) % 256,
        255,
    ]
    .map(|c| c as u8)
}

/// Writes the image `name` in `dir`, `SIDE` texels a side, each `texel` gives.
pub(crate) fn write(dir: &Path, name: &str, texel: impl Fn(u32, u32) -> [u8; 4]) {
    let picture = image::RgbaImage::from_fn(SIDE, SIDE, |x, y| image::Rgba(texel(x, y)));
    (picture.save_with_format(dir.join(name), image::ImageFormat::Png))
        .expect("the image is written");
}

/// The library of `materials`, the textures of the source each reading one of `images` in `dir`,
/// the job drawing each material of `graphs` — its name, then its test graph's — by the graph, its
/// HLOD a layer merging its materials, as a library reads graphs only where a layer of the job
/// bakes (`Library::new`).
pub(crate) fn library(
    dir: &Path,
    (images, materials): (&[&str], Value),
    graphs: &[(&str, &str)],
) -> Library {
    let g = json!({
        "asset": {"version": "2.0"},
        "images": images.iter().map(|uri| json!({"uri": uri})).collect::<Vec<_>>(),
        "textures": (0..images.len()).map(|at| json!({"source": at})).collect::<Vec<_>>(),
        "materials": materials,
    });
    let mut o = crate::tests::fixtures::options(dir.to_path_buf(), dir.join("cache"));
    let merged = json!({"name": "merged", "builder": "merge", "mergeMaterials": true});
    o.hlod = crate::Hlod::read(Some(&json!({ "layers": [merged] })));
    let named: Map<String, Value> = (graphs.iter())
        .map(|(name, graph)| ((*name).to_owned(), json!({"graph": wire(graph)})))
        .collect();
    o.materials = MaterialOptions::read(None, None, Some(&Value::Object(named)));
    let count = g["materials"].as_array().map_or(0, Vec::len) as u64;
    let all: BTreeSet<Option<u64>> = (0..count).map(Some).collect();
    Library::new((&g, &[][..], dir), &all, (&o, 0)).expect("the library")
}

/// The largest difference of a channel between the texels of `a` and `b`, one for one.
pub(crate) fn apart(a: &[[u8; 4]], b: &[[u8; 4]]) -> i16 {
    assert_eq!(a.len(), b.len());
    let channels = a
        .iter()
        .zip(b)
        .flat_map(|(x, y)| (0..4).map(|k| (x[k], y[k])));
    (channels.map(|(x, y)| (i16::from(x) - i16::from(y)).abs()))
        .max()
        .unwrap_or(0)
}
