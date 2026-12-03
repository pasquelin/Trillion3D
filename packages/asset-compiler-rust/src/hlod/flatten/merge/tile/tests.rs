//! A source's normal map read through a UV transform (`KHR_texture_transform`) bakes into a merged
//! entry the normals the same map bakes on coordinates written transformed: the map's texels lie in
//! the transformed coordinate's frame, which the bake turns with the read
//! (`gpu/frame.wgsl`'s `uvCotangentFrame`, the engine's rule printed whole).
use super::{baked, Read};
use crate::hlod::flatten::bake::sources::{Library, Piece, Sources};
use crate::hlod::flatten::bake::Maps;
use crate::trace::surface::material::NORMAL_SLOT;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::Path;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

/// The side of the entry's tile, in texels.
const SIZE: usize = 8;
/// A floor, `u` along `x` and `v` along `y`: its corners, positions and coordinates, its normal up.
const CORNERS: [[f32; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
const INDICES: [u32; 6] = [0, 1, 2, 0, 2, 3];

/// A normal map whose every texel leans toward its own `+u`, (0.6, 0, 0.8), as its bytes hold it.
fn leaning() -> Vec<u8> {
    let mut png = Vec::new();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([204, 128, 229, 255]))
        .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
        .expect("the map encodes");
    png
}

/// The library of two materials wearing the map `png`: the first through the transform
/// `transform`, the second as it is.
fn library(png: &[u8], transform: Value) -> Library {
    let g = json!({
        "asset": {"version": "2.0"},
        "buffers": [{"byteLength": png.len()}],
        "bufferViews": [{"buffer": 0, "byteLength": png.len()}],
        "images": [{"bufferView": 0, "mimeType": "image/png"}],
        "textures": [{"source": 0}],
        "materials": [
            {"normalTexture": {"index": 0, "extensions": {"KHR_texture_transform": transform}}},
            {"normalTexture": {"index": 0}}
        ]
    });
    let cache = crate::tests::directories::scratch("bake-uv-frame", "library");
    let o = crate::tests::fixtures::options(cache.clone(), cache);
    let materials = BTreeSet::from([Some(0), Some(1)]);
    Library::new((&g, png, Path::new(".")), &materials, (&o, 0)).expect("the library")
}

/// The normal image of the floor, its corners at the coordinates `uv`, wearing `material`, baked
/// into a tile laid out as the floor itself.
fn normals(library: &Library, material: u64, uv: [[f32; 2]; 4]) -> Vec<[u8; 4]> {
    let positions: Vec<f32> = CORNERS.iter().flat_map(|&[x, y]| [x, y, 0.0]).collect();
    let carried = [
        Attribute {
            flag: FLAG_UV,
            width: 2,
            values: uv.concat(),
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
    let laid = INDICES
        .as_chunks::<3>()
        .0
        .iter()
        .map(|t| t.map(|v| CORNERS[v as usize].map(f64::from)))
        .collect::<Vec<_>>();
    let sources = Sources::of(&[piece], library);
    let maps = (SIZE, Maps::default());
    let entry = baked(Read::Own(&sources), &laid, maps, library).expect("the bake");
    entry.normal.expect("a normal image").texels
}

/// Each texel of `a` within `slack` of `b`'s, every channel.
fn alike(a: &[[u8; 4]], b: &[[u8; 4]], slack: i16) -> bool {
    let near = |x: &[u8; 4], y: &[u8; 4]| {
        (0..4).all(|k| (i16::from(x[k]) - i16::from(y[k])).abs() <= slack)
    };
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| near(x, y))
}

/// The floor's coordinates written through the rows `[a, b, c, d, e, f]` the library read of the
/// transform (`u' = a·u + b·v + c`, `v' = d·u + e·v + f`).
fn written(rows: [f64; 6]) -> [[f32; 2]; 4] {
    let [a, b, c, d, e, f] = rows;
    CORNERS.map(|[u, v]| {
        let (u, v) = (f64::from(u), f64::from(v));
        [(a * u + b * v + c) as f32, (d * u + e * v + f) as f32]
    })
}

#[test]
fn a_turned_normal_map_bakes_as_the_same_map_on_coordinates_written_turned() {
    let png = leaning();
    let transforms = [
        json!({"rotation": std::f64::consts::FRAC_PI_2, "offset": [0.25, 0.5]}),
        json!({"rotation": 0.7, "scale": [2.0, 0.5], "offset": [-0.3, 0.1]}),
        json!({"rotation": -2.4, "scale": [-1.0, 1.5]}),
    ];
    for transform in transforms {
        let library = library(&png, transform.clone());
        let rows = library.surface(Some(0)).transforms[NORMAL_SLOT];
        let turned = normals(&library, 0, CORNERS);
        let baked_in_uvs = normals(&library, 1, written(rows));
        assert!(
            alike(&turned, &baked_in_uvs, 2),
            "{transform}: {:?} against {:?}",
            &turned[..2],
            &baked_in_uvs[..2]
        );
        // The map is read and the turn shows: the same map on the floor's own coordinates leans
        // elsewhere.
        assert!(
            !alike(&turned, &normals(&library, 1, CORNERS), 8),
            "{transform}"
        );
    }
}

#[test]
fn a_map_turned_a_quarter_leans_the_normal_toward_where_its_own_u_runs() {
    // Turned a quarter, the map's `+u` runs along the floor's `+v`: the baked normal leans along
    // the tile's bitangent, the merged mesh's map holding (0, −0.6, 0.8) (`tangent_space`'s `−y`).
    let library = library(&leaning(), json!({"rotation": std::f64::consts::FRAC_PI_2}));
    let expected = [128, 51, 230, 255];
    for texel in normals(&library, 0, CORNERS) {
        assert!(alike(&[texel], &[expected], 2), "{texel:?}");
    }
}
