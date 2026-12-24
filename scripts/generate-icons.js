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

// Atom logo generator: Dark navy background, turquoise orbits and center nucleus with electron dots
function drawIcon(x, y, w, h) {
  // Background: dark navy [11, 25, 44]
  let r = 11, g = 25, b = 44;

  const cx = w / 2;
  const cy = h / 2;
  const scale = w / 512;

  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Nucleus in center
  const nucleusRadius = 32 * scale;
  if (dist < nucleusRadius) {
    r = 6;
    g = 182;
    b = 212; // turquoise
    return [r, g, b];
  } else if (dist < nucleusRadius + 5 * scale) {
    r = 56;
    g = 189;
    b = 248; // light blue glow
    return [r, g, b];
  }

  const rx = 190 * scale;
  const ry = 70 * scale;
  const ringThickness = 5 * scale;

  function checkEllipse(angle, rxVal, ryVal) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rotX = dx * cos + dy * sin;
    const rotY = -dx * sin + dy * cos;
    const eq = (rotX * rotX) / (rxVal * rxVal) + (rotY * rotY) / (ryVal * ryVal);
    return Math.abs(eq - 1.0) < (ringThickness / rxVal);
  }

  if (checkEllipse(0, rx, ry) || checkEllipse(Math.PI / 3, rx, ry) || checkEllipse(-Math.PI / 3, rx, ry)) {
    r = 6;
    g = 182;
    b = 212;
  }

  // Electrons (bright dots)
  const electronRadius = 9 * scale;
  const e1x = cx + rx * 0.75;
  const e1y = cy;
  if (Math.sqrt((x - e1x) ** 2 + (y - e1y) ** 2) < electronRadius) {
    r = 255; g = 255; b = 255;
  }

  const angle2 = Math.PI / 3;
  const e2x = cx + (rx * Math.cos(angle2) * 0.5 - ry * Math.sin(angle2) * -0.5); // approximate position on rotated orbit
  // Let's use simpler fixed electron positions for clean look:
  const edots = [
    { angle: 0, dist: rx },
    { angle: Math.PI / 3, dist: rx * 0.8 },
    { angle: -Math.PI / 3, dist: rx * 0.8 },
  ];

  for (const ed of edots) {
    const cos = Math.cos(ed.angle);
    const sin = Math.sin(ed.angle);
    // check along orbit 1
    const ex1 = cx + ed.dist * cos;
    const ey1 = cy + (ed.dist * (ry / rx)) * sin;
    if (Math.sqrt((x - ex1) ** 2 + (y - ey1) ** 2) < electronRadius) {
      r = 255; g = 255; b = 255;
    }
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
