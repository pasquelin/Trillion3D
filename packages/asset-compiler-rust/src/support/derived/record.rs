//! The bytes of a derived result, field after field: every number little-endian as it is held —
//! a float by its bits, so what is read back is the value stored to the bit —, a list or a text
//! led by its length. `Record` writes them, `Fields` reads them back bounded: a field past the end,
//! a length longer than what is left or a flag other than 0 or 1 reads as `None`, and the result
//! is built again rather than read wrong.

use crate::support::le::Cursor;

/// The bytes of a result being written.
#[derive(Default)]
pub(crate) struct Record(Vec<u8>);

impl Record {
    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.0
    }
    pub(crate) fn u8(&mut self, value: u8) {
        self.0.push(value);
    }
    pub(crate) fn flag(&mut self, value: bool) {
        self.u8(u8::from(value));
    }
    pub(crate) fn u32(&mut self, value: u32) {
        self.0.extend_from_slice(&value.to_le_bytes());
    }
    pub(crate) fn u64(&mut self, value: u64) {
        self.0.extend_from_slice(&value.to_le_bytes());
    }
    pub(crate) fn size(&mut self, value: usize) {
        self.u64(value as u64);
    }
    pub(crate) fn f32(&mut self, value: f32) {
        self.u32(value.to_bits());
    }
    pub(crate) fn f64(&mut self, value: f64) {
        self.u64(value.to_bits());
    }
    /// `values` led by their count, each written by `write` (`Fields::list` reads them back).
    fn list<T: Copy>(&mut self, values: &[T], write: impl Fn(&mut Self, T)) {
        self.size(values.len());
        values.iter().for_each(|&v| write(self, v));
    }
    pub(crate) fn f32s(&mut self, values: &[f32]) {
        self.list(values, Self::f32);
    }
    pub(crate) fn u32s(&mut self, values: &[u32]) {
        self.list(values, Self::u32);
    }
    pub(crate) fn sizes(&mut self, values: &[usize]) {
        self.list(values, Self::size);
    }
    pub(crate) fn bytes(&mut self, bytes: &[u8]) {
        self.size(bytes.len());
        self.0.extend_from_slice(bytes);
    }
    pub(crate) fn text(&mut self, text: &str) {
        self.bytes(text.as_bytes());
    }
    /// `value`, led by whether it is there.
    pub(crate) fn option<T>(&mut self, value: Option<T>, write: impl FnOnce(&mut Self, T)) {
        self.flag(value.is_some());
        if let Some(value) = value {
            write(self, value);
        }
    }
}

/// The fields of a result's bytes, read in the order they were written by the bounded cursor
/// every little-endian reader walks.
pub(crate) struct Fields<'a>(Cursor<'a>);

impl<'a> Fields<'a> {
    pub(crate) fn new(bytes: &'a [u8]) -> Self {
        Self(Cursor::new(bytes))
    }
    /// Whether every byte was read: a result read whole and no more.
    pub(crate) fn done(&self) -> bool {
        self.0.done()
    }
    fn take(&mut self, length: usize) -> Option<&'a [u8]> {
        self.0.take(length)
    }
    fn word<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
    pub(crate) fn u8(&mut self) -> Option<u8> {
        self.0.u8()
    }
    pub(crate) fn flag(&mut self) -> Option<bool> {
        match self.u8()? {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        }
    }
    pub(crate) fn u32(&mut self) -> Option<u32> {
        self.word().map(u32::from_le_bytes)
    }
    pub(crate) fn u64(&mut self) -> Option<u64> {
        self.word().map(u64::from_le_bytes)
    }
    pub(crate) fn size(&mut self) -> Option<usize> {
        usize::try_from(self.u64()?).ok()
    }
    pub(crate) fn f32(&mut self) -> Option<f32> {
        self.u32().map(f32::from_bits)
    }
    pub(crate) fn f64(&mut self) -> Option<f64> {
        self.u64().map(f64::from_bits)
    }
    /// A list's length, refused when its items, `item` bytes each at least, would pass the end.
    pub(crate) fn count(&mut self, item: usize) -> Option<usize> {
        let count = self.size()?;
        let left = self.0.rest().len();
        (count.checked_mul(item.max(1))? <= left).then_some(count)
    }
    /// `count` items, each read by `read`.
    pub(crate) fn list<T>(
        &mut self,
        item: usize,
        read: impl Fn(&mut Self) -> Option<T>,
    ) -> Option<Vec<T>> {
        let count = self.count(item)?;
        (0..count).map(|_| read(self)).collect()
    }
    pub(crate) fn f32s(&mut self) -> Option<Vec<f32>> {
        self.list(4, Self::f32)
    }
    pub(crate) fn u32s(&mut self) -> Option<Vec<u32>> {
        self.list(4, Self::u32)
    }
    pub(crate) fn sizes(&mut self) -> Option<Vec<usize>> {
        self.list(8, Self::size)
    }
    pub(crate) fn bytes(&mut self) -> Option<Vec<u8>> {
        let count = self.count(1)?;
        self.take(count).map(<[u8]>::to_vec)
    }
    pub(crate) fn text(&mut self) -> Option<String> {
        String::from_utf8(self.bytes()?).ok()
    }
    /// `N` values, each read by `read`.
    pub(crate) fn array<const N: usize, T: Default>(
        &mut self,
        read: impl Fn(&mut Self) -> Option<T>,
    ) -> Option<[T; N]> {
        let mut out: [T; N] = std::array::from_fn(|_| T::default());
        for value in &mut out {
            *value = read(self)?;
        }
        Some(out)
    }
    /// A value led by whether it is there (`Record::option`).
    pub(crate) fn option<T>(
        &mut self,
        read: impl FnOnce(&mut Self) -> Option<T>,
    ) -> Option<Option<T>> {
        match self.flag()? {
            true => read(self).map(Some),
            false => Some(None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Behaviour: every field reads back as written, a float to the bit, and bytes cut short or
    // a flag that is no flag read as nothing.
    #[test]
    fn fields_read_back_as_written_and_refuse_what_is_cut() {
        let mut record = Record::default();
        record.u8(7);
        record.flag(true);
        record.u32(u32::MAX);
        record.size(12);
        record.f32(-0.0);
        record.f64(f64::NAN);
        record.f32s(&[1.5, f32::MIN_POSITIVE]);
        record.sizes(&[3, 0]);
        record.text("cell");
        record.option(Some(2.25f64), Record::f64);
        record.option(None::<u32>, Record::u32);
        let bytes = record.into_bytes();
        let mut fields = Fields::new(&bytes);
        assert_eq!(fields.u8(), Some(7));
        assert_eq!(fields.flag(), Some(true));
        assert_eq!(fields.u32(), Some(u32::MAX));
        assert_eq!(fields.size(), Some(12));
        assert_eq!(fields.f32().map(f32::to_bits), Some((-0.0f32).to_bits()));
        assert_eq!(fields.f64().map(f64::to_bits), Some(f64::NAN.to_bits()));
        assert_eq!(fields.f32s(), Some(vec![1.5, f32::MIN_POSITIVE]));
        assert_eq!(fields.sizes(), Some(vec![3, 0]));
        assert_eq!(fields.text().as_deref(), Some("cell"));
        assert_eq!(fields.option(Fields::f64), Some(Some(2.25)));
        assert_eq!(fields.option(Fields::u32), Some(None));
        assert!(fields.done());
        assert_eq!(Fields::new(&bytes[..3]).u32(), None);
        assert_eq!(Fields::new(&[2]).flag(), None);
        // A length past the end is refused before anything is allocated for it.
        let mut long = Record::default();
        long.size(usize::MAX / 2);
        assert_eq!(Fields::new(&long.into_bytes()).f32s(), None);
    }
}
