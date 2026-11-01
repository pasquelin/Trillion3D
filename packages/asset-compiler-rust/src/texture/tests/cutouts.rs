//! A blended material whose image holds a cutout is cut; one that lets light through is not.
use super::*;
use crate::texture::cutouts::{cut_blended_cutouts, holds_a_cut};

/// An image of alphas `alphas` in a row.
fn row(alphas: &[u8]) -> image::RgbaImage {
    rgba_from(alphas.len() as u32, 1, |x, _| {
        [9, 9, 9, alphas[x as usize]]
    })
}

/// A scene whose material 0 blends image 0, of alphas `alphas` in a row, written under `dir`, with
/// the fields of `more` over it and those of `scene` over the document; `cut_blended_cutouts` run
/// on it.
fn blending_in(dir: &Path, alphas: &[u8], more: Value, scene: Value) -> Value {
    row(alphas).save(dir.join("base.png")).expect("image");
    let mut material = json!({
        "alphaMode": "BLEND",
        "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}},
    });
    for (key, value) in more.as_object().expect("fields") {
        material[key] = value.clone();
    }
    let mut g = json!({
        "images": [{"uri": "base.png"}],
        "textures": [{"source": 0}],
        "materials": [material],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
    });
    for (key, value) in scene.as_object().expect("fields") {
        g[key] = value.clone();
    }
    let used = BTreeSet::from([0]);
    cut_blended_cutouts(&options(dir), &mut g, (&[], dir), &used).expect("cut");
    g
}

fn blending(dir: &Path, alphas: &[u8], more: Value) -> Value {
    blending_in(dir, alphas, more, json!({}))
}

#[test]
fn a_cut_stands_at_the_two_ends_but_for_its_rim() {
    assert!(holds_a_cut(&row(&[0, 0, 255, 255])));
    let mut sparse = vec![0; 90];
    sparse.extend([255; 10]);
    assert!(holds_a_cut(&row(&sparse)));
    // A gradient covers too much of its image to be a rim.
    let gradient: Vec<u8> = (0..=255).step_by(5).collect();
    assert!(!holds_a_cut(&row(&gradient)));
    // Nothing solid: a dirty pane, whose cut would leave nothing of it.
    assert!(!holds_a_cut(&row(&[0, 0, 0, 20])));
    // Nothing clear: an image with no alpha, which a cut would not cut.
    assert!(!holds_a_cut(&row(&[255, 255, 255, 255])));
    assert!(!holds_a_cut(&row(&[])));
}

#[test]
fn a_plateau_between_the_ends_is_an_alpha_meant() {
    // An atlas: a wall, its glass at a half, a little padding. As much rim as a leaf's, all flat.
    let mut atlas = vec![255; 80];
    atlas.extend([128; 12]);
    atlas.extend([0; 8]);
    assert!(!holds_a_cut(&row(&atlas)));
    // Glass counted among the ends: its plateau is no hole, nor a solid surface.
    let mut window = vec![255; 10];
    window.extend([15; 90]);
    assert!(!holds_a_cut(&row(&window)));
    let mut tinted = vec![235; 90];
    tinted.extend([0; 10]);
    assert!(!holds_a_cut(&row(&tinted)));
    // The same share falling away from one texel to the next is an edge.
    let mut edge = vec![255; 80];
    edge.extend((0..12).map(|i| 240 - 20 * i as u8));
    edge.extend([0; 8]);
    assert!(holds_a_cut(&row(&edge)));
}

#[test]
fn a_leaf_is_cut_and_a_gradient_stays_blended() {
    let dir = scratch("texture-preview", "cutout-leaf");
    let g = blending(&dir, &[0, 0, 255, 255], json!({}));
    assert_eq!(g["materials"][0]["alphaMode"], "MASK");
    assert_eq!(g["materials"][0]["alphaCutoff"], 0.5);
    let dir = scratch("texture-preview", "cutout-gradient");
    let g = blending(&dir, &[0, 80, 160, 255], json!({}));
    assert_eq!(g["materials"][0]["alphaMode"], "BLEND");
}

#[test]
fn what_the_image_cannot_tell_stays_blended() {
    let dir = scratch("texture-preview", "cutout-part");
    let part = json!({"pbrMetallicRoughness": {"baseColorTexture": {
        "index": 0,
        "extensions": {"KHR_texture_transform": {"scale": [0.5, 0.5]}},
    }}});
    let g = blending(&dir, &[0, 0, 255, 255], part);
    assert_eq!(g["materials"][0]["alphaMode"], "BLEND");
    let fading = |kind: &str| {
        json!({
            "accessors": [{"type": kind}],
            "meshes": [{"primitives": [{"attributes": {"COLOR_0": 0}, "material": 0}]}],
        })
    };
    let dir = scratch("texture-preview", "cutout-fade");
    let g = blending_in(&dir, &[0, 0, 255, 255], json!({}), fading("VEC4"));
    assert_eq!(g["materials"][0]["alphaMode"], "BLEND");
    let dir = scratch("texture-preview", "cutout-tint");
    let g = blending_in(&dir, &[0, 0, 255, 255], json!({}), fading("VEC3"));
    assert_eq!(g["materials"][0]["alphaMode"], "MASK");
}

#[test]
fn what_the_author_made_see_through_stays_blended() {
    let dir = scratch("texture-preview", "cutout-faded");
    let faded = json!({"pbrMetallicRoughness": {
        "baseColorTexture": {"index": 0},
        "baseColorFactor": [1.0, 1.0, 1.0, 0.5],
    }});
    let g = blending(&dir, &[0, 0, 255, 255], faded);
    assert_eq!(g["materials"][0]["alphaMode"], "BLEND");
    let dir = scratch("texture-preview", "cutout-glass");
    let glass = json!({"extensions": {"KHR_materials_transmission": {"transmissionFactor": 1.0}}});
    let g = blending(&dir, &[0, 0, 255, 255], glass);
    assert_eq!(g["materials"][0]["alphaMode"], "BLEND");
}

/// A grimy pane's alpha, noise low above nothing and spots of mud, lets light through everywhere.
#[test]
fn a_faint_noise_is_no_hole() {
    let alphas: Vec<u8> = (0..200)
        .map(|at: u32| match at % 50 {
            0 => 255,
            _ => 5 + (at * 7 % 21) as u8,
        })
        .collect();
    assert!(!holds_a_cut(&row(&alphas)));
}

// Behaviour: a dirty pane's veil may touch zero: its clear texels are not holes for the most part.
#[test]
fn a_noise_that_touches_zero_is_no_hole() {
    let alphas: Vec<u8> = (0..1024)
        .map(|at: u32| match at % 50 {
            0 => 255,
            _ => (at * 7 % 27) as u8,
        })
        .collect();
    assert!(!holds_a_cut(&row(&alphas)));
}
