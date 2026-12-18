//! Tests of the two contracts, and of them alone: what the router chooses, what it refuses, and
//! what the image registry can read. Each format's behaviour is proven in its fixture.
use super::*;
use crate::tests::directories::scratch;
use std::{fs, path::PathBuf};

mod bmp;
mod dds;
mod exr;
mod gif;
mod hdr;
mod icc;
mod image_registry;
mod ktx2;
mod png;
mod psd;
mod router;
mod tga;
mod tiff;
mod webp;

/// Pixels of a driver that yields RGBA8. The contract has two outputs: a test that expects the
/// first says so, rather than letting an irrefutable `let` assume it.
fn rgba8(decoded: image::ImageDecoded) -> ::image::RgbaImage {
    match decoded.image {
        image::DecodedImage::Rgba8(pixels) => pixels,
        image::DecodedImage::RgbaF32 { .. } => panic!("this driver must yield RGBA8"),
    }
}

/// RGBA8 bytes a fixture of eight pixels must yield: `colours`, each with the alpha that is its own.
fn with_alpha(colours: &[[u8; 3]; 8], alpha: &[u8; 8]) -> Vec<u8> {
    colours
        .iter()
        .zip(alpha)
        .flat_map(|(colour, alpha)| [colour[0], colour[1], colour[2], *alpha])
        .collect()
}

/// What a driver declared around the pixels: its transfer function and the named reasons of what
/// the file carried without the output being able to carry it, in the order it recorded them.
fn declared(driver: &str, name: &str, max_alloc: u64) -> (image::Transfer, Vec<&'static str>) {
    let bytes = fixture(driver, name);
    let decoded =
        image::decode(&bytes, max_alloc).unwrap_or_else(|error| panic!("{name}: {error}"));
    (decoded.transfer, decoded.notes)
}

/// What a container a test wrote declared around its pixels: its transfer function, the named
/// reasons it recorded, and the bytes of its RGBA8 image.
fn declared_bytes(
    case: &str,
    file: &[u8],
    max_alloc: u64,
) -> (image::Transfer, Vec<&'static str>, Vec<u8>) {
    let decoded =
        image::decode(file, max_alloc).unwrap_or_else(|reason| panic!("{case} : {reason}"));
    let (transfer, notes) = (decoded.transfer, decoded.notes.clone());
    (transfer, notes, rgba8(decoded).into_raw())
}

/// The same file, a thirty-two-bit little-endian word replaced at `at`. Refusals are written that
/// way: a valid container, then exactly the field the case puts in fault.
fn patched(mut file: Vec<u8>, at: usize, value: u32) -> Vec<u8> {
    file[at..at + 4].copy_from_slice(&value.to_le_bytes());
    file
}

/// RGBA8 image the registry yields for a fixture of `tests/fixtures/formats/<pilote>/`: this driver claims it
/// by its bytes, and it has the expected dimensions.
fn decoded_rgba8(driver: &str, name: &str, max_alloc: u64, size: (u32, u32)) -> ::image::RgbaImage {
    let bytes = claimed(driver, name);
    let decoded =
        rgba8(image::decode(&bytes, max_alloc).unwrap_or_else(|error| panic!("{name}: {error}")));
    assert_eq!(decoded.dimensions(), size, "{name}");
    decoded
}

/// The bytes of a fixture of `tests/fixtures/formats/<driver>/`, which this driver claims by them.
fn claimed(driver: &str, name: &str) -> Vec<u8> {
    let bytes = fixture(driver, name);
    let claimed = image::by_head(&bytes).expect("a driver claims these bytes");
    assert_eq!(claimed.name(), driver, "{name}");
    bytes
}

/// The pixels `decoded_rgba8` yields, in read order of the decoded image.
fn rgba8_pixels(driver: &str, name: &str, max_alloc: u64, size: (u32, u32)) -> Vec<[u8; 4]> {
    let image = decoded_rgba8(driver, name, max_alloc, size);
    image.pixels().map(|pixel| pixel.0).collect()
}

/// The float pixels the registry yields for a fixture, in read order of the decoded image: this
/// driver claims it by its bytes, and it has the expected dimensions.
fn f32_pixels(driver: &str, name: &str, max_alloc: u64, size: (u32, u32)) -> Vec<[f32; 4]> {
    let bytes = claimed(driver, name);
    let (width, height, data) =
        rgba_f32(image::decode(&bytes, max_alloc).unwrap_or_else(|e| panic!("{name}: {e}")));
    assert_eq!((width, height), size, "{name}");
    data.as_chunks::<4>().0.to_vec()
}

/// What a driver claims by extension: each writing names it, under its MIME type.
fn assert_claims(driver: &str, mime: &str, extensions: &[&str]) {
    for extension in extensions {
        let path = PathBuf::from(format!("albedo.{extension}"));
        let claimed = image::by_extension(&path).expect("claimed");
        assert_eq!(claimed.name(), driver, "{extension}");
        assert_eq!(claimed.mime(), mime, "{extension}");
    }
}

/// Named refusals of a driver: each fixture stays claimed by its bytes, then comes out as a
/// report reason, never as a panic.
fn assert_refusals(driver: &str, max_alloc: u64, cases: &[(&str, &str)]) {
    for (name, reason) in cases {
        let bytes = fixture(driver, name);
        assert_eq!(
            image::by_head(&bytes).map(|claimed| claimed.name()),
            Some(driver),
            "{name}"
        );
        assert_eq!(
            image::decode(&bytes, max_alloc).err(),
            Some(*reason),
            "{name}"
        );
    }
}

/// The allocation ceiling of a driver on a fixture: `room` bytes decode it, one byte less is the
/// named refusal `reason`, never an allocation attempted.
fn assert_ceiling(driver: &str, name: &str, room: u64, reason: &str) {
    let bytes = fixture(driver, name);
    assert_eq!(
        image::decode(&bytes, room - 1).err(),
        Some(reason),
        "{name}: one byte short"
    );
    assert!(
        image::decode(&bytes, room).is_ok(),
        "{name}: just enough room"
    );
}

/// Values of a driver that yields float, with the dimensions it announces.
fn rgba_f32(decoded: image::ImageDecoded) -> (u32, u32, Vec<f32>) {
    match decoded.image {
        image::DecodedImage::RgbaF32 {
            width,
            height,
            data,
        } => (width, height, data),
        image::DecodedImage::Rgba8(_) => panic!("this driver must yield float"),
    }
}

/// Bytes of a real corpus file, stored in `tests/fixtures/formats/<folder>/`.
fn fixture(folder: &str, name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/formats")
        .join(folder)
        .join(name);
    fs::read(path).unwrap_or_else(|error| panic!("{folder}/{name}: {error}"))
}

/// Reference image of the BMP and GIF fixtures, 4 × 2 pixels, top row first: four frank colours
/// then three mixes whose each component is exactly carried by five bits, and each green also by
/// six. That is what lets both 16-bit BMP writings yield those bytes and not their neighbours; GIF,
/// being indexed, yields them out of its table without rounding.
const REFERENCE_RGB: [[u8; 3]; 8] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 255],
    [0, 0, 0],
    [247, 206, 8],
    [16, 49, 239],
    [132, 239, 66],
];

/// The sixteen reference pixels of the TGA and DDS fixtures, top row first: opaque, partial and
/// zero alpha, so the slightest clipping of the channel shows. The TGA fixtures are their own
/// 4 × 2 image, the first eight; the DDS surfaces are 4 × 4.
const REFERENCE_RGBA: [[u8; 4]; 16] = [
    [255, 0, 0, 255],
    [0, 255, 0, 128],
    [0, 0, 255, 255],
    [255, 255, 0, 64],
    [0, 0, 0, 0],
    [255, 255, 255, 255],
    [17, 34, 51, 68],
    [200, 100, 50, 150],
    [10, 20, 30, 40],
    [240, 230, 220, 210],
    [1, 2, 3, 4],
    [250, 251, 252, 253],
    [128, 128, 128, 128],
    [0, 128, 255, 32],
    [255, 128, 0, 224],
    [64, 96, 128, 160],
];
