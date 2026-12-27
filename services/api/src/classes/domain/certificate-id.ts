const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const CERTIFICATE_ID = /^[A-Z2-7]{26}$/;

// Unpadded base32 (RFC 4648). The caller supplies 16 random bytes.
export function certificateId(bytes: Uint8Array): string {
  let bits = 0;
  let pending = 0;
  let id = "";
  for (const byte of bytes) {
    pending = ((pending << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      id += ALPHABET.charAt((pending >> bits) & 31);
    }
  }
  if (bits > 0) id += ALPHABET.charAt((pending << (5 - bits)) & 31);
  return id;
}
