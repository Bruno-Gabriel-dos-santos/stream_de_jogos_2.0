// RLE Decoder - JavaScript implementation for v2.1
// Decodes the 3-channel (RGB) RLE compressed frames from the server agent
const RLEDecoder = {
  // State
  frameBuffer: null,   // ArrayBuffer of the current frame
  width: 0,
  height: 0,

  // Decode RLE compressed data into raw RGBA pixels suitable for canvas ImageData
  // The compressed format is: [width:4][height:4][R-channel data][G-channel data][B-channel data]
  // Each channel's data: run-length encoded as [(count:u16, value:u8)...]
  decode(compressedData) {
    const view = new DataView(compressedData);
    let offset = 0;

    // Read header: width (u32), height (u32)
    this.width = view.getUint32(offset, true); offset += 4;
    this.height = view.getUint32(offset, true); offset += 4;

    const totalPixels = this.width * this.height;
    const outputSize = totalPixels * 4; // RGBA
    this.frameBuffer = new ArrayBuffer(outputSize);
    const output = new Uint8ClampedArray(this.frameBuffer);

    // Decode each channel separately
    // R channel -> output[0], output[4], output[8]...
    // G channel -> output[1], output[5], output[9]...
    // B channel -> output[2], output[6], output[10]...
    // A channel = 255

    for (let channel = 0; channel < 3; channel++) {
      const channelSize = view.getUint32(offset, true); offset += 4;
      offset = this.decodeChannel(view, offset, output, channel, totalPixels);
    }

    // Set alpha channel to 255
    for (let i = 3; i < outputSize; i += 4) {
      output[i] = 255;
    }

    return {
      buffer: this.frameBuffer,
      width: this.width,
      height: this.height,
    };
  },

  decodeChannel(view, offset, output, channelOffset, totalPixels) {
    let pixelIndex = channelOffset;
    const channelEnd = totalPixels * 4;

    while (pixelIndex < channelEnd) {
      if (offset + 2 > view.byteLength) break;

      const count = view.getUint16(offset, true); offset += 2;
      const value = view.getUint8(offset); offset += 1;

      // Write 'count' pixels of 'value' for this channel
      for (let i = 0; i < count && pixelIndex < channelEnd; i++) {
        output[pixelIndex] = value;
        pixelIndex += 4; // skip to next pixel's same channel
      }
    }

    return offset;
  },

  // Get ImageData for canvas rendering
  getImageData(decoded) {
    return new ImageData(
      new Uint8ClampedArray(decoded.buffer),
      decoded.width,
      decoded.height
    );
  },

  reset() {
    this.frameBuffer = null;
    this.width = 0;
    this.height = 0;
  }
};
