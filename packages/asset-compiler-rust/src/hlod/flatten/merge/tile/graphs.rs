//! A material graph bakes as a page draws it (`bake/gpu/graph.wgsl`, the graph's code the job's
//! host translated from the runtime's own compile): a merged entry worn by a graph equal to a plain
//! material bakes the texels the plain material bakes, base colour, normal, metal-roughness and
//! emission, within one unit of a byte — the graph finds a texture's footprint from the
//! neighbouring texels' coordinates, the plain material from the triangle's, two roundings of one
//! footprint —: an image read as stored, minified so its levels are read; the same image placed by
//! the transform glTF's `KHR_texture_transform` names; its rows read from the last, as the plain
//! material reads the image turned upside down; a normal map. What no plain material shows — a
//! place in the world, a mask, an opacity — is held to what the runtime computes (`drawn`).
use super::{baked, Baked, Read};
use crate::hlod::flatten::bake::sources::{Library, Piece, Sources};
use crate::hlod::flatten::bake::Maps;
pub(super) use crate::tests::graphs::{apart, library, write};
use crate::tests::graphs::{tinted, SIDE};
use serde_json::{json, Value};
use std::fs;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};
mod drawn;

/// The side of the entry's tile, in texels: an image's (`SIDE`) over the floor's two periods along
/// `u` and one and a half along `v`, eight and six of its texels a tile's texel — minified, its
/// levels read.
pub(super) const SIZE: usize = 16;
/// A floor, `x` along `u` and `y` along `v`: its corners and triangles, its normal up.
const CORNERS: [[f32; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
const INDICES: [u32; 6] = [0, 1, 2, 0, 2, 3];

/// The normal map `bumps.png` at `x`, `y`: leaning along both axes, by turns.
fn bumps(x: u32, y: u32) -> [u8; 4] {
    let wave = |t: u32| (128.0 + 90.0 * (t as f32 * 0.7).sin()) as u8;
    [wave(x + 3 * y), wave(2 * x + y + 5), 200, 255]
}

/// The floor wearing `material`, its first texture set alone, its coordinates `span` times its own
/// and its place moved by `place`, baked into a tile laid out as the floor itself, the maps `maps`.
pub(super) fn floor(
    library: &Library,
    material: u64,
    (span, place): ([f32; 2], [f32; 3]),
    maps: Maps,
) -> Baked {
    let positions: Vec<f32> = (CORNERS.iter())
        .flat_map(|&[x, y]| [x + place[0], y + place[1], place[2]])
        .collect();
    let uv: Vec<f32> = (CORNERS.iter())
        .flat_map(|&[u, v]| [u * span[0], v * span[1]])
        .collect();
    let carried = [
        Attribute {
            flag: FLAG_UV,
            width: 2,
            values: uv,
        },
        Attribute {
            flag: FLAG_NORMAL,
            width: 3,
            values: [0.0, 0.0, 1.0].repeat(4),
        },
    ];
    let piece = Piece {
        material: Some(material),
        positions: &positions,
        carried: &carried,
        indices: &INDICES,
    };
    let laid: Vec<[[f64; 2]; 3]> = (INDICES.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| CORNERS[v as usize].map(f64::from)))
        .collect();
    let sources = Sources::of(&[piece], library);
    baked(Read::Own(&sources), &laid, (SIZE, maps), library).expect("the bake")
}

/// The images `b` holds of the four a merged entry bakes here: base colour, normal, metal-roughness,
/// emission.
fn images(b: &Baked) -> [Vec<[u8; 4]>; 4] {
    let maps = [&b.normal, &b.metal_rough, &b.emission].map(|i| i.as_ref().expect("baked"));
    [&b.base, maps[0], maps[1], maps[2]].map(|image| image.texels.clone())
}

/// Whether the texels of `image` differ among themselves: it was read, not a constant.
fn varies(image: &[[u8; 4]]) -> bool {
    image.iter().any(|texel| texel != &image[0])
}

#[test]
fn a_graph_bakes_the_texels_of_the_plain_material_it_equals() {
    let dir = crate::tests::directories::scratch("bake-graph", "plain");
    write(&dir, "tinted.png", tinted);
    write(&dir, "tinted-flipped.png", |x, y| tinted(x, SIDE - 1 - y));
    write(&dir, "bumps.png", bumps);
    let plain = |texture: Value| {
        json!({"emissiveFactor": [0.3, 0.1, 0.0],
            "pbrMetallicRoughness": {"baseColorTexture": texture,
                "baseColorFactor": [0.5, 0.25, 1.0, 1.0], "roughnessFactor": 0.7,
                "metallicFactor": 0.2}})
    };
    let placement = json!({"KHR_texture_transform": {"offset": [0.25, 0.5], "rotation": 0.3,
        "scale": [2.0, 3.0]}});
    let materials = json!([
        plain(json!({"index": 0})), {"name": "tinted"},
        plain(json!({"index": 0, "extensions": placement})), {"name": "turned"},
        plain(json!({"index": 1})), {"name": "flipped"},
        {"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.6, 0.4, 1.0]},
            "normalTexture": {"index": 2}}, {"name": "bumped"},
    ]);
    let graphs = ["tinted", "turned", "flipped", "bumped"].map(|name| (name, name));
    let library = library(
        &dir,
        (
            &["tinted.png", "tinted-flipped.png", "bumps.png"],
            materials,
        ),
        &graphs,
    );
    let maps = Maps {
        roughness: true,
        metallic: true,
        specular: true,
        emissive: true,
        ..Maps::default()
    };
    for (pair, name) in graphs.iter().map(|(name, _)| name).enumerate() {
        let at = 2 * pair as u64;
        assert!(
            library.graph(Some(at + 1)).is_some(),
            "the job draws `{name}` by its graph"
        );
        let bake = |material| floor(&library, material, ([2.0, 1.5], [0.0; 3]), maps);
        let (plain, graph) = (bake(at), bake(at + 1));
        assert_eq!(plain.emission_strength, graph.emission_strength, "{name}");
        let (plain, graph) = (images(&plain), images(&graph));
        // A plain material's roughness and metallic are glTF's where it names none; a graph's
        // the outputs' fallbacks: the bumped pair is held to its colour and its normal.
        let compared = if *name == "bumped" { 2 } else { 4 };
        for (k, (plain, graph)) in plain.iter().zip(&graph).take(compared).enumerate() {
            let off = apart(plain, graph);
            assert!(
                off <= 1,
                "{name}, image {k}: {off} apart, {:?} against {:?}",
                &plain[..3],
                &graph[..3]
            );
        }
        let read = if *name == "bumped" {
            &graph[1]
        } else {
            &graph[0]
        };
        assert!(
            varies(read),
            "{name}: its image is read, filtered and repeated"
        );
    }
    fs::remove_dir_all(&dir).expect("cleanup");
}
