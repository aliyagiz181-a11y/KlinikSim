const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function generatePng(width, height, drawPixel) {
  const rowBytes = 1 + width * 3;
  const rawData = Buffer.alloc(height * rowBytes);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowBytes;
    rawData[rowOffset] = 0; // filter type 0
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * 3;
      const [r, g, b] = drawPixel(x, y, width, height);
      rawData[pixelOffset] = r;
      rawData[pixelOffset + 1] = g;
      rawData[pixelOffset + 2] = b;
    }
  }

  const compressed = zlib.deflateSync(rawData);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function createChunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    const crcVal = zlib.crc32(Buffer.concat([typeBuf, data]));
    crcBuf.writeUInt32BE(crcVal >>> 0, 0);
    return Buffer.concat([length, typeBuf, data, crcBuf]);
  }

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const ihdrChunk = createChunk('IHDR', ihdrData);
  const idatChunk = createChunk('IDAT', compressed);
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

// Draw function: Dark navy background, turquoise/white medical cross in center, rounded corners or clean design
function drawIcon(x, y, w, h) {
  // Background: dark navy [15, 23, 42]
  let r = 15, g = 23, b = 42;

  const cx = w / 2;
  const cy = h / 2;
  const barW = w * 0.22;
  const barL = w * 0.65;

  const inVertical = Math.abs(x - cx) < barW / 2 && Math.abs(y - cy) < barL / 2;
  const inHorizontal = Math.abs(y - cy) < barW / 2 && Math.abs(x - cx) < barL / 2;

  if (inVertical || inHorizontal) {
    // White medical cross or turquoise accent [6, 182, 212]
    r = 255;
    g = 255;
    b = 255;
  }

  // Optional subtle circle/badge background for cross
  const distFromCenter = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
  const radius = w * 0.38;
  if (distFromCenter < radius && distFromCenter > radius - w * 0.03) {
    // border ring in turquoise
    r = 6;
    g = 182;
    b = 212;
  }

  return [r, g, b];
}

const publicDir = path.join(__dirname, '..', 'public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

// 180x180 apple-touch-icon.png
const icon180 = generatePng(180, 180, drawIcon);
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), icon180);
console.log('Generated apple-touch-icon.png (180x180)');

// 512x512 icon-512.png
const icon512 = generatePng(512, 512, drawIcon);
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), icon512);
console.log('Generated icon-512.png (512x512)');
