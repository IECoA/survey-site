/**
 * Minimal self-contained QR Code SVG generator (ISO/IEC 18004).
 * Supports Byte mode, Error Correction Level M, Versions 1..10 (up to 213 UTF-8 bytes).
 * Zero external dependencies.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecLen - 1] = gfMul(gen[ecLen], factor);
  }
  return rem;
}

// EC Level M specs for Versions 1..10:
// [version, dataCodewords, ecPerBlock, blocks: [[count, dataCwPerBlock], ...], alignCoords]
const VERSION_SPECS = [
  null,
  { v: 1, dataCw: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { v: 2, dataCw: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { v: 3, dataCw: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { v: 4, dataCw: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { v: 5, dataCw: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { v: 6, dataCw: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { v: 7, dataCw: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { v: 8, dataCw: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { v: 9, dataCw: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { v: 10, dataCw: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

const VERSION_INFO_BITS = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

function encodeBytes(text) {
  const bytes = new TextEncoder().encode(text);
  let spec = null;
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const totalBitsNeeded = 4 + countBits + bytes.length * 8;
    if (totalBitsNeeded <= VERSION_SPECS[v].dataCw * 8) {
      spec = VERSION_SPECS[v];
      break;
    }
  }
  if (!spec) {
    throw new Error('URL too long for QR Version 10');
  }

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, spec.v <= 9 ? 8 : 16);
  // Data bytes
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = spec.dataCw * 8;
  // Terminator (up to 4 zeros)
  const termLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    dataCw.push(byte);
  }
  // Pad codewords alternating 0xEC, 0x11
  let padToggle = 0;
  while (dataCw.length < spec.dataCw) {
    dataCw.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  // Split into RS blocks & interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let b = 0; b < count; b++) {
      const slice = dataCw.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }

  const interleaved = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      interleaved.push(blk[i]);
    }
  }

  return { spec, codewords: interleaved };
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size)); // 0 = empty, 1 = dark, -1 = light
}

function placeFinder(mat, isFunc, r0, c0) {
  const size = mat.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark =
        inside &&
        (dr === 0 ||
          dr === 6 ||
          dc === 0 ||
          dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      mat[r][c] = dark ? 1 : -1;
      isFunc[r][c] = 1;
    }
  }
}

function placeAlignment(mat, isFunc, r0, c0) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark =
        Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
      mat[r0 + dr][c0 + dc] = dark ? 1 : -1;
      isFunc[r0 + dr][c0 + dc] = 1;
    }
  }
}

function computeFormatBits(mask) {
  // EC Level M = 00 (2 bits), mask = 3 bits
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function writeFormatInfo(mat, isFunc, mask) {
  const size = mat.length;
  const bits = computeFormatBits(mask);

  // Copy 1: around top-left finder
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  // Copy 2: bottom-left & top-right
  const coords2 = [
    [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8],
    [size - 5, 8], [size - 6, 8], [size - 7, 8],
    [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5],
    [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1],
  ];

  for (let i = 0; i < 15; i++) {
    const bit = (bits >>> (14 - i)) & 1;
    const val = bit ? 1 : -1;
    const [r1, c1] = coords1[i];
    const [r2, c2] = coords2[i];
    mat[r1][c1] = val;
    isFunc[r1][c1] = 1;
    mat[r2][c2] = val;
    isFunc[r2][c2] = 1;
  }
}

function writeVersionInfo(mat, isFunc, version) {
  if (version < 7) return;
  const size = mat.length;
  const bits = VERSION_INFO_BITS[version];
  for (let i = 0; i < 18; i++) {
    const bit = (bits >>> i) & 1;
    const val = bit ? 1 : -1;
    const a = Math.floor(i / 3);
    const b = size - 11 + (i % 3);
    mat[a][b] = val;
    isFunc[a][b] = 1;
    mat[b][a] = val;
    isFunc[b][a] = 1;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function penaltyScore(mat) {
  const n = mat.length;
  let score = 0;

  // Rule 1: 5+ same-colored modules in a row/column
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3: finder-like patterns 10111010000 or 00001011101
  const matchFinderLike = (line) => {
    let hits = 0;
    for (let i = 0; i <= line.length - 11; i++) {
      const p1 =
        line[i] === 1 && line[i + 1] === -1 && line[i + 2] === 1 &&
        line[i + 3] === 1 && line[i + 4] === 1 && line[i + 5] === -1 &&
        line[i + 6] === 1 && line[i + 7] === -1 && line[i + 8] === -1 &&
        line[i + 9] === -1 && line[i + 10] === -1;
      const p2 =
        line[i] === -1 && line[i + 1] === -1 && line[i + 2] === -1 &&
        line[i + 3] === -1 && line[i + 4] === 1 && line[i + 5] === -1 &&
        line[i + 6] === 1 && line[i + 7] === 1 && line[i + 8] === 1 &&
        line[i + 9] === -1 && line[i + 10] === 1;
      if (p1 || p2) hits++;
    }
    return hits * 40;
  };
  for (let r = 0; r < n; r++) score += matchFinderLike(mat[r]);
  for (let c = 0; c < n; c++) {
    const col = new Int8Array(n);
    for (let r = 0; r < n; r++) col[r] = mat[r][c];
    score += matchFinderLike(col);
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) dark++;
    }
  }
  const percent = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  score += k * 10;

  return score;
}

export function generateQrMatrix(text) {
  const { spec, codewords } = encodeBytes(text);
  const size = spec.v * 4 + 17;
  const base = createMatrix(size);
  const isFunc = createMatrix(size);

  // Finder patterns
  placeFinder(base, isFunc, 0, 0);
  placeFinder(base, isFunc, 0, size - 7);
  placeFinder(base, isFunc, size - 7, 0);

  // Alignment patterns
  const coords = spec.align;
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      const r = coords[i];
      const c = coords[j];
      if (isFunc[r][c]) continue;
      placeAlignment(base, isFunc, r, c);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const val = i % 2 === 0 ? 1 : -1;
    if (!isFunc[6][i]) {
      base[6][i] = val;
      isFunc[6][i] = 1;
    }
    if (!isFunc[i][6]) {
      base[i][6] = val;
      isFunc[i][6] = 1;
    }
  }

  // Dark module
  base[size - 8][8] = 1;
  isFunc[size - 8][8] = 1;

  // Reserve format & version info
  writeFormatInfo(base, isFunc, 0);
  writeVersionInfo(base, isFunc, spec.v);

  // Place data bits in zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        base[r][c] = bit ? 1 : -1;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick the best
  let bestMask = 0;
  let bestScore = Infinity;
  let bestMat = null;

  for (let mask = 0; mask < 8; mask++) {
    const cand = base.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCondition(mask, r, c)) {
          cand[r][c] = -cand[r][c];
        }
      }
    }
    writeFormatInfo(cand, isFunc, mask);
    const sc = penaltyScore(cand);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestMat = cand;
    }
  }

  return bestMat;
}

export function renderQrSvg(text, { sizePx = 220, quietZone = 4 } = {}) {
  const mat = generateQrMatrix(text);
  const n = mat.length;
  const total = n + quietZone * 2;
  let paths = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) {
        paths += `M${c + quietZone},${r + quietZone}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${total} ${total}" role="img" aria-label="QR-код ссылки на опрос"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#18181b"/></svg>`;
}
