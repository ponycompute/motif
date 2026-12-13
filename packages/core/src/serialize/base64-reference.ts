// The TypeScript base64 that the WebAssembly path in ./base64 replaces. It still handles what
// the fast path leaves alone (small inputs, and text only atob's forgiving rules accept), and
// it is what runs where WebAssembly cannot.

const CHUNK_SIZE = 0x8000;

export function bytesToBase64Reference(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + CHUNK_SIZE),
    );
  }
  return btoa(binary);
}

export function base64ToBytesReference(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
