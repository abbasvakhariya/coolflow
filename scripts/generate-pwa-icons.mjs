import { mkdir, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";

const output = new URL("../static/icons/", import.meta.url);
await mkdir(output, { recursive: true });

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type);
  const body = Buffer.concat([name, data]);
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), 8 + data.length);
  return result;
}

function makeIcon(size) {
  const scale = 3;
  const width = size * scale;
  const highRes = Buffer.alloc(width * width * 4);
  const background = [78, 111, 228, 255];
  for (let i = 0; i < highRes.length; i += 4) {
    highRes[i] = background[0]; highRes[i + 1] = background[1];
    highRes[i + 2] = background[2]; highRes[i + 3] = background[3];
  }

  const center = width / 2;
  const radius = size * 0.34 * scale;
  const stroke = size * 0.037 * scale;
  const white = [255, 255, 255, 255];
  const pixel = (x, y) => (y * width + x) * 4;
  const line = (x1, y1, x2, y2, thickness) => {
    const padding = thickness + 1;
    const left = Math.max(0, Math.floor(Math.min(x1, x2) - padding));
    const right = Math.min(width - 1, Math.ceil(Math.max(x1, x2) + padding));
    const top = Math.max(0, Math.floor(Math.min(y1, y2) - padding));
    const bottom = Math.min(width - 1, Math.ceil(Math.max(y1, y2) + padding));
    const dx = x2 - x1, dy = y2 - y1, length = dx * dx + dy * dy;
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const projection = length ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length)) : 0;
      const ox = x - (x1 + projection * dx), oy = y - (y1 + projection * dy);
      if (ox * ox + oy * oy <= thickness * thickness) {
        const at = pixel(x, y);
        highRes[at] = white[0]; highRes[at + 1] = white[1]; highRes[at + 2] = white[2]; highRes[at + 3] = 255;
      }
    }
  };

  for (let arm = 0; arm < 6; arm++) {
    const angle = arm * Math.PI / 3;
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const vx = -uy, vy = ux;
    line(center, center, center + ux * radius, center + uy * radius, stroke);
    const branchDistance = radius * 0.69;
    const bx = center + ux * branchDistance, by = center + uy * branchDistance;
    for (const side of [-1, 1]) {
      line(bx, by, bx - ux * radius * 0.14 + vx * side * radius * 0.16,
        by - uy * radius * 0.14 + vy * side * radius * 0.16, stroke * 0.88);
    }
  }

  const data = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    data[row] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
        const at = pixel(x * scale + sx, y * scale + sy);
        r += highRes[at]; g += highRes[at + 1]; b += highRes[at + 2]; a += highRes[at + 3];
      }
      const at = row + 1 + x * 4;
      const samples = scale * scale;
      data[at] = Math.round(r / samples); data[at + 1] = Math.round(g / samples);
      data[at + 2] = Math.round(b / samples); data[at + 3] = Math.round(a / samples);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(data)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const size of [180, 192, 512]) {
  await writeFile(new URL(`coolflow-${size}.png`, output), makeIcon(size));
}
console.log("Generated Coolflow PWA icons (180, 192, 512 px).");
