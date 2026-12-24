//! CRX3 signed data as defined in Chromium components/crx_file/crx3.proto.
//! A developer signature establishes integrity, not store approval.
use ring::signature::{self, UnparsedPublicKey};
use sha2::{Digest, Sha256};
use spki::{der::Decode, ObjectIdentifier, SubjectPublicKeyInfoRef};

fn varint(input: &mut &[u8]) -> Option<u32> {
    let mut value = 0;
    for shift in (0..32).step_by(7) {
        let (&byte, rest) = input.split_first()?;
        *input = rest;
        if shift == 28 && byte > 15 {
            return None;
        }
        value |= u32::from(byte & 127) << shift;
        if byte < 128 {
            return (shift == 0 || byte != 0).then_some(value);
        }
    }
    None
}

fn field<'a>(input: &mut &'a [u8]) -> Option<(u32, &'a [u8])> {
    let tag = varint(input)?;
    if tag & 7 != 2 {
        return None;
    }
    let len = varint(input)? as usize;
    let (bytes, rest) = input.split_at_checked(len)?;
    *input = rest;
    Some((tag >> 3, bytes))
}

fn proof(kind: u32, mut data: &[u8], signed: &[u8], id: &[u8]) -> Option<bool> {
    let (mut key, mut sig) = (None, None);
    while !data.is_empty() {
        match field(&mut data)? {
            (1, bytes) if key.is_none() => key = Some(bytes),
            (2, bytes) if sig.is_none() => sig = Some(bytes),
            _ => return None,
        }
    }
    let der = key?;
    let info = SubjectPublicKeyInfoRef::from_der(der).ok()?;
    let oid = info.algorithm.oid;
    let params = info.algorithm.parameters?;
    let alg: &dyn signature::VerificationAlgorithm = match kind {
        2 if oid == ObjectIdentifier::new_unwrap("1.2.840.113549.1.1.1") && params.is_null() => {
            &signature::RSA_PKCS1_2048_8192_SHA256
        }
        3 if oid == ObjectIdentifier::new_unwrap("1.2.840.10045.2.1")
            && params.decode_as::<ObjectIdentifier>().ok()? == ObjectIdentifier::new_unwrap("1.2.840.10045.3.1.7") => {
            &signature::ECDSA_P256_SHA256_ASN1
        }
        _ => return None,
    };
    UnparsedPublicKey::new(alg, info.subject_public_key.as_bytes()?).verify(signed, sig?).ok()?;
    Some(&Sha256::digest(der)[..16] == id)
}

pub(super) fn verify(bytes: &[u8]) -> Option<usize> {
    if !bytes.starts_with(b"Cr24\x03\0\0\0") {
        return None;
    }
    let len = u32::from_le_bytes(bytes.get(8..12)?.try_into().ok()?) as usize;
    if len > 1024 * 1024 {
        return None;
    }
    let start = 12 + len;
    let mut header = bytes.get(12..start)?;
    let archive = bytes.get(start..)?.strip_prefix(b"PK\x03\x04")?;
    if archive.is_empty() {
        return None;
    }
    let mut proofs = Vec::new();
    let mut payload = None;
    let mut contents = false;
    while !header.is_empty() {
        match field(&mut header)? {
            pair @ (2 | 3, _) if proofs.len() < 8 => proofs.push(pair),
            (4, _) if !contents => contents = true,
            (10000, data) if payload.is_none() => payload = Some(data),
            _ => return None,
        }
    }
    let payload = payload?;
    let mut fields = payload;
    let (1, id) = field(&mut fields)? else { return None };
    if id.len() != 16 || !fields.is_empty() || proofs.is_empty() {
        return None;
    }
    let mut signed = Vec::with_capacity(20 + payload.len() + bytes.len() - start);
    signed.extend_from_slice(b"CRX3 SignedData\0");
    signed.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    signed.extend_from_slice(payload);
    signed.extend_from_slice(&bytes[start..]);
    let mut developer = false;
    for (kind, data) in proofs {
        developer |= proof(kind, data, &signed, id)?;
    }
    developer.then_some(start)
}

#[cfg(test)]
mod tests;
