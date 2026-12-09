//! The square a metre wide the tile's tests bake: `x` along `u` and `y` along `v`, its normal up.
use crate::hlod::flatten::bake::sources::Piece;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

/// The square's corners and triangles.
pub(super) const CORNERS: [[f32; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
pub(super) const INDICES: [u32; 6] = [0, 1, 2, 0, 2, 3];

/// A square's positions and what it carries.
pub(super) type Square = (Vec<f32>, [Attribute; 2]);

/// The square moved by `place`, its corners' coordinates `uv`, its normal up.
pub(super) fn square_at(place: [f32; 3], uv: Vec<f32>) -> Square {
    let positions = (CORNERS.iter())
        .flat_map(|&[x, y]| [x + place[0], y + place[1], place[2]])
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
    (positions, carried)
}

/// The square `square` wearing `material`.
pub(super) fn piece(material: u64, (positions, carried): &Square) -> Piece<'_> {
    Piece {
        material: Some(material),
        positions,
        carried,
        indices: &INDICES,
    }
}

/// The square's triangles laid out in the tile as the square itself.
pub(super) fn laid() -> Vec<[[f64; 2]; 3]> {
    (INDICES.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| CORNERS[v as usize].map(f64::from)))
        .collect()
}
