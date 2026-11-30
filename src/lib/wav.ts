const ascii = (view: DataView, offset: number) =>
  String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );

// PCM and IEEE float: the formats a speech-to-text service decodes without
// further ado, and the ones whose duration follows from their size.
const PCM = 1;
const IEEE_FLOAT = 3;

/**
 * The length in seconds of the samples a WAV file holds, or undefined when the
 * bytes are not uncompressed WAV. The duration counts the bytes actually
 * present after the data chunk's header, not the size the header declares,
 * which a sender could understate.
 */
export const wavDurationSeconds = (bytes: Uint8Array): number | undefined => {
  if (bytes.byteLength < 12) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(view, 0) !== "RIFF" || ascii(view, 8) !== "WAVE") {
    return undefined;
  }

  let byteRate: number | undefined;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(view, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.byteLength) {
        return undefined;
      }
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if (
        (format !== PCM && format !== IEEE_FLOAT) ||
        channels === 0 ||
        sampleRate === 0 ||
        bitsPerSample === 0 ||
        bitsPerSample % 8 !== 0
      ) {
        return undefined;
      }
      byteRate = sampleRate * channels * (bitsPerSample / 8);
    } else if (id === "data") {
      return byteRate === undefined
        ? undefined
        : (bytes.byteLength - body) / byteRate;
    }

    // Chunks are padded to an even size.
    offset = body + size + (size % 2);
  }

  return undefined;
};
