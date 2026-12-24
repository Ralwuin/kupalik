//! Valve ikili KeyValues çözücü (Steam'in `appcache/stats/*.bin` dosyaları).
//! Tip baytları: 0x00 nesne, 0x01 dize, 0x02/0x04/0x06 int32, 0x03 float32, 0x07 uint64, 0x0A int64, 0x08/0x0B bitiş.

use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq)]
pub enum Kv {
    Obj(BTreeMap<String, Kv>),
    Str(String),
    Int(i32),
    Float(f32),
    U64(u64),
    I64(i64),
}

#[derive(Debug, PartialEq, Eq)]
pub enum KvError {
    Truncated,
    UnknownType(u8),
    /// Bozuk dosya: nesneler anlamsız derinlikte iç içe.
    TooDeep,
}

impl Kv {
    pub fn get(&self, key: &str) -> Option<&Kv> {
        match self {
            Kv::Obj(m) => m.get(key),
            _ => None,
        }
    }

    pub fn as_obj(&self) -> Option<&BTreeMap<String, Kv>> {
        match self {
            Kv::Obj(m) => Some(m),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Kv::Str(s) => Some(s),
            _ => None,
        }
    }

    /// Tamsayı türlerinden herhangi birini i64 olarak verir.
    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Kv::Int(v) => Some(*v as i64),
            Kv::U64(v) => Some(*v as i64),
            Kv::I64(v) => Some(*v),
            _ => None,
        }
    }
}

pub fn parse(bytes: &[u8]) -> Result<Kv, KvError> {
    let mut r = Reader { b: bytes, i: 0 };
    r.object(0)
}

/// Steam dosyalarında gerçek derinlik 10'u geçmez; bozuk bir dosya yığını taşırıp uygulamayı kapatamasın.
const MAX_DEPTH: u32 = 64;

struct Reader<'a> {
    b: &'a [u8],
    i: usize,
}

impl Reader<'_> {
    fn take(&mut self, n: usize) -> Result<&[u8], KvError> {
        let end = self.i.checked_add(n).ok_or(KvError::Truncated)?;
        let s = self.b.get(self.i..end).ok_or(KvError::Truncated)?;
        self.i = end;
        Ok(s)
    }

    fn byte(&mut self) -> Result<u8, KvError> {
        Ok(self.take(1)?[0])
    }

    fn cstr(&mut self) -> Result<String, KvError> {
        let rest = self.b.get(self.i..).ok_or(KvError::Truncated)?;
        let len = rest.iter().position(|&c| c == 0).ok_or(KvError::Truncated)?;
        let s = String::from_utf8_lossy(&rest[..len]).into_owned();
        self.i += len + 1;
        Ok(s)
    }

    fn arr<const N: usize>(&mut self) -> Result<[u8; N], KvError> {
        Ok(self.take(N)?.try_into().expect("uzunluk"))
    }

    fn object(&mut self, depth: u32) -> Result<Kv, KvError> {
        if depth > MAX_DEPTH {
            return Err(KvError::TooDeep);
        }
        let mut m = BTreeMap::new();
        loop {
            let t = self.byte()?;
            if t == 0x08 || t == 0x0B {
                return Ok(Kv::Obj(m));
            }
            let key = self.cstr()?;
            let v = match t {
                0x00 => self.object(depth + 1)?,
                0x01 => Kv::Str(self.cstr()?),
                0x02 | 0x04 | 0x06 => Kv::Int(i32::from_le_bytes(self.arr()?)),
                0x03 => Kv::Float(f32::from_le_bytes(self.arr()?)),
                0x07 => Kv::U64(u64::from_le_bytes(self.arr()?)),
                0x0A => Kv::I64(i64::from_le_bytes(self.arr()?)),
                other => return Err(KvError::UnknownType(other)),
            };
            m.insert(key, v);
        }
    }
}

#[cfg(test)]
pub(crate) fn encode(kv: &Kv) -> Vec<u8> {
    fn obj(m: &BTreeMap<String, Kv>, out: &mut Vec<u8>) {
        for (k, v) in m {
            let tag = match v {
                Kv::Obj(_) => 0x00,
                Kv::Str(_) => 0x01,
                Kv::Int(_) => 0x02,
                Kv::Float(_) => 0x03,
                Kv::U64(_) => 0x07,
                Kv::I64(_) => 0x0A,
            };
            out.push(tag);
            out.extend_from_slice(k.as_bytes());
            out.push(0);
            match v {
                Kv::Obj(inner) => obj(inner, out),
                Kv::Str(s) => {
                    out.extend_from_slice(s.as_bytes());
                    out.push(0);
                }
                Kv::Int(i) => out.extend_from_slice(&i.to_le_bytes()),
                Kv::Float(f) => out.extend_from_slice(&f.to_le_bytes()),
                Kv::U64(u) => out.extend_from_slice(&u.to_le_bytes()),
                Kv::I64(i) => out.extend_from_slice(&i.to_le_bytes()),
            }
        }
        out.push(0x08);
    }
    let mut out = Vec::new();
    match kv {
        Kv::Obj(m) => obj(m, &mut out),
        _ => panic!("kök bir nesne olmalı"),
    }
    out
}

/// Testlerde nesne kurmak için kısa yol: `o(&[("a", Kv::Int(1))])`.
#[cfg(test)]
pub(crate) fn o(pairs: &[(&str, Kv)]) -> Kv {
    Kv::Obj(pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Kv {
        o(&[
            ("cache", o(&[
                ("crc", Kv::Int(-5)),
                ("name", Kv::Str("Hollow Knight".into())),
                ("ratio", Kv::Float(0.5)),
                ("big", Kv::U64(u64::MAX)),
                ("neg", Kv::I64(-42)),
                ("1", o(&[("data", Kv::Int(7))])),
            ])),
        ])
    }

    #[test]
    fn parse_roundtrips_nested_objects_and_all_types() {
        assert_eq!(parse(&encode(&sample())), Ok(sample()));
    }

    #[test]
    fn parse_rejects_truncated_input() {
        let bytes = encode(&sample());
        assert_eq!(parse(&bytes[..bytes.len() - 3]), Err(KvError::Truncated));
    }

    #[test]
    fn parse_rejects_unknown_type() {
        assert_eq!(parse(&[0x05, b'a', 0, 0x08]), Err(KvError::UnknownType(0x05)));
    }

    #[test]
    fn int_like_types_read_as_i64() {
        assert_eq!(Kv::Int(-3).as_i64(), Some(-3));
        assert_eq!(Kv::Str("x".into()).as_i64(), None);
    }

    #[test]
    fn absurdly_nested_input_is_an_error_not_a_crash() {
        let bytes: Vec<u8> = std::iter::repeat_n([0x00, b'a', 0], 300).flatten().collect();
        assert_eq!(parse(&bytes), Err(KvError::TooDeep));
    }
}
