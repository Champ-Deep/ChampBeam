"use client";
// Voxel QR by Louis Studios.
// 402 more hand-made React components at https://studios.lou15.com/?ref=21st-code
// Vendored from 21st.dev on 11 Dec 2026. Only change: non-null and tuple type assertions so it passes this
// repo's noUncheckedIndexedAccess; the compiled JavaScript is byte-identical to the original. Lint skips this file.
import * as React from "react";

/**
 * Voxel QR: a blossom tree made of voxels stands on an isometric tile that is a real, scannable QR code of
 * the link typed under it. Tap the tree and the camera spins down until the canopy and the tile read as one
 * flat code; type and the canopy rebuilds around the new code.
 */
export interface VoxelQRProps {
  /** The link (or any text) to encode, for controlled use. Pair with onValueChange. */
  value?: string;
  /** Starting link when uncontrolled. */
  defaultValue?: string;
  /** Called with the new text whenever the field changes. */
  onValueChange?: (value: string) => void;
  /** Which face is shown, for controlled use: "tree" (isometric scene) or "code" (flat, scannable from above). */
  view?: "tree" | "code";
  /** Starting view when uncontrolled. */
  defaultView?: "tree" | "code";
  /** Called when the view flips by tap, keyboard or the demo. */
  onViewChange?: (view: "tree" | "code") => void;
  /** Called after every encode with the version, size, error level and the module grid (1 = dark), row by row. */
  onEncode?: (info: { version: number; size: number; level: "L" | "M" | "Q" | "H"; modules: number[][] }) => void;
  /** Lowest error correction level to use. Stronger levels are picked automatically when the corner square needs them. */
  level?: "L" | "M" | "Q" | "H";
  /** Draws a fourth finder square in the bottom-right corner so all four tile corners match. It is only kept when the code still decodes with margin. Defaults to true. */
  cornerSquare?: boolean;
  /** Shows the link field under the scene. Defaults to true. */
  showInput?: boolean;
  /** Placeholder for the empty field. */
  placeholder?: string;
  /** Accessible name of the link field. */
  inputLabel?: string;
  /** Plays a looping demo (flip, type a path, flip, delete it) without any input. Defaults to false. */
  demo?: boolean;
  /** Page colour behind the scene. */
  background?: string;
  /** Deep canopy colour, used low in the canopy and on shaded voxels. */
  blossomDeep?: string;
  /** Main canopy colour. */
  blossom?: string;
  /** Light canopy colour, used on the highest voxels. */
  blossomLight?: string;
  /** Main grass colour for dark modules outside the canopy. */
  grass?: string;
  /** Light grass colour mixed into the dark modules. */
  grassLight?: string;
  /** Olive accent colour sprinkled into the dark modules. */
  moss?: string;
  /** Colour of the light modules (the tile surface). */
  ground?: string;
  /** Colour of the ground under the canopy. */
  soil?: string;
  /** Trunk colour. */
  bark?: string;
  /** Background of the link field. */
  fieldColor?: string;
  /** Text colour of the link field. */
  textColor?: string;
  /** Caret and focus ring colour. */
  accent?: string;
  /** Font stack for the link field. */
  font?: string;
  /** Class name for the root element. */
  className?: string;
  /** Inline styles for the root element. */
  style?: React.CSSProperties;
}

// QR-START: QR code encoder (byte mode, levels L to H, versions 1 to 40), written for this file
type QRLevel = "L" | "M" | "Q" | "H";
type QRCode = { size: number; version: number; level: QRLevel; mask: number; dark: Uint8Array; func: Uint8Array; corner: boolean };

// Error correction codewords per block and number of blocks, by level (L, M, Q, H) and version 1..40.
const QR_ECC_LEN = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const QR_BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
const QR_LEVELS: QRLevel[] = ["L", "M", "Q", "H"];
const QR_FORMAT_BITS = [1, 0, 3, 2];

function qrGfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function qrRsDivisor(degree: number): number[] {
  const out = new Array(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = qrGfMul(out[j], root);
      if (j + 1 < degree) out[j] ^= out[j + 1];
    }
    root = qrGfMul(root, 2);
  }
  return out;
}

function qrRsRemainder(data: number[], divisor: number[]): number[] {
  const out = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (out.shift() as number);
    out.push(0);
    for (let i = 0; i < divisor.length; i++) out[i]! ^= qrGfMul(divisor[i]!, factor);
  }
  return out;
}

function qrRawModules(ver: number): number {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const a = Math.floor(ver / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}

function qrDataCodewords(ver: number, li: number): number {
  return Math.floor(qrRawModules(ver) / 8) - QR_ECC_LEN[li]![ver - 1]! * QR_BLOCKS[li]![ver - 1]!;
}

function qrAlignPositions(ver: number, size: number): number[] {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let pos = size - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

function qrMaskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

/** Penalty score from the QR specification (lower reads better). */
function qrPenalty(dark: Uint8Array, size: number): number {
  let score = 0;
  const at = (x: number, y: number) => dark[y * size + x];
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < size; a++) {
      let run = 1;
      let prev = pass ? at(a, 0) : at(0, a);
      for (let b = 1; b < size; b++) {
        const v = pass ? at(a, b) : at(b, a);
        if (v === prev) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score++;
        } else {
          run = 1;
          prev = v;
        }
      }
      for (let b = 0; b + 10 < size; b++) {
        let s1 = true, s2 = true;
        const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
        for (let k = 0; k < 11; k++) {
          const v = pass ? at(a, b + k) : at(b + k, a);
          if (v !== p1[k]) s1 = false;
          if (v !== p1[10 - k]) s2 = false;
        }
        if (s1) score += 40;
        if (s2) score += 40;
      }
    }
  }
  for (let y = 0; y + 1 < size; y++)
    for (let x = 0; x + 1 < size; x++) {
      const v = at(x, y);
      if (v === at(x + 1, y) && v === at(x, y + 1) && v === at(x + 1, y + 1)) score += 3;
    }
  let total = 0;
  for (let i = 0; i < dark.length; i++) total += dark[i]!;
  const k = Math.ceil(Math.abs(total * 20 - dark.length * 10) / dark.length) - 1;
  score += Math.max(0, k) * 10;
  return score;
}

/** Is (x, y) inside the decorative fourth finder square in the bottom-right corner, and is it dark there? */
function qrCornerAt(size: number, x: number, y: number): number {
  if (x < size - 8 || y < size - 8) return -1;
  const d = Math.max(Math.abs(x - (size - 4)), Math.abs(y - (size - 4)));
  return d !== 2 && d !== 4 ? 1 : 0;
}

/**
 * Encodes text (UTF-8, byte mode) as a QR code. With corner on, a fourth finder square is drawn in the
 * bottom-right corner like the other three; the version, level and mask are then chosen so the codewords it
 * covers stay well inside what the error correction repairs, and it is left out when no choice is safe.
 */
function encodeQR(text: string, minLevel: QRLevel = "M", corner = true): QRCode {
  const bytes = Array.from(new TextEncoder().encode(text));
  const startLi = Math.max(0, QR_LEVELS.indexOf(minLevel));
  const plans: Array<[number, number, boolean]> = [];
  // Smallest version first at the requested level; with the corner square, also try stronger levels and one
  // version up before giving the corner square up.
  let firstVer = 0;
  for (let ver = 1; ver <= 40; ver++) {
    const cc = ver < 10 ? 8 : 16;
    if (4 + cc + bytes.length * 8 <= qrDataCodewords(ver, startLi) * 8) { firstVer = ver; break; }
  }
  if (!firstVer) throw new Error("Text too long for a QR code");
  // Measured with a real decoder on warped, blurred captures: up to version 4 the corner square reads as well as a
  // plain code; above that it costs reliability, so long links get the plain three-finder code.
  if (corner && firstVer <= 4) {
    for (let ver = firstVer; ver <= Math.min(4, firstVer + 2); ver++)
      for (let li = startLi; li < 4; li++) plans.push([ver, li, true]);
  }
  plans.push([firstVer, startLi, false]);
  for (const [ver, li, withCorner] of plans) {
    const cc = ver < 10 ? 8 : 16;
    const cap = qrDataCodewords(ver, li) * 8;
    if (4 + cc + bytes.length * 8 > cap) continue;
    const code = qrBuild(bytes, ver, li, withCorner);
    if (code) return code;
  }
  return qrBuild(bytes, firstVer, startLi, false) as QRCode;
}

function qrBuild(bytes: number[], ver: number, li: number, corner: boolean): QRCode | null {
  const size = ver * 4 + 17;
  const cc = ver < 10 ? 8 : 16;
  // Bit stream: byte mode, length, data, terminator, padding.
  const bits: number[] = [];
  const put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4);
  put(bytes.length, cc);
  for (const b of bytes) put(b, 8);
  const capBits = qrDataCodewords(ver, li) * 8;
  put(0, Math.min(4, capBits - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let k = 0; k < 8; k++) v = (v << 1) | bits[i + k]!;
    data.push(v);
  }
  // Error correction blocks, interleaved; remember which block each final codeword belongs to.
  const nBlocks = QR_BLOCKS[li]![ver - 1]!;
  const eccLen = QR_ECC_LEN[li]![ver - 1]!;
  const raw = Math.floor(qrRawModules(ver) / 8);
  const nShort = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks);
  const div = qrRsDivisor(eccLen);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
    k += dat.length;
    const ecc = qrRsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const words: number[] = [];
  const blockOf: number[] = [];
  for (let i = 0; i < blocks[0]!.length; i++)
    for (let j = 0; j < blocks.length; j++)
      if (i !== shortLen - eccLen || j >= nShort) { words.push(blocks[j]![i]!); blockOf.push(j); }
  // Function patterns.
  const dark = new Uint8Array(size * size);
  const func = new Uint8Array(size * size);
  const set = (x: number, y: number, v: boolean) => { dark[y * size + x] = v ? 1 : 0; func[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [fx, fy] of [[3, 3], [size - 4, 3], [3, size - 4]] as Array<[number, number]>) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = fx + dx, y = fy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
  }
  const al = qrAlignPositions(ver, size);
  for (let i = 0; i < al.length; i++)
    for (let j = 0; j < al.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) set(al[i]! + dx, al[j]! + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  const drawFormat = (mask: number) => {
    const d = (QR_FORMAT_BITS[li]! << 3) | mask;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((d << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const v = ((b >>> i) & 1) === 1;
      const a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, v);
      set(c, a, v);
    }
  }
  // Data placement in the zigzag order; keep which codeword lands on each module.
  const wordAt = new Int32Array(size * size).fill(-1);
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - vert : vert;
        const idx = y * size + x;
        if (!func[idx] && bi < words.length * 8) {
          dark[idx] = (words[bi >>> 3]! >>> (7 - (bi & 7))) & 1;
          wordAt[idx] = bi >>> 3;
          bi++;
        }
      }
  }
  // Mask choice: the lowest penalty, after the corner square is drawn, among masks that keep the corner safe.
  const tolerance = Math.floor(eccLen / 2) - Math.max(2, Math.round(eccLen / 8));
  let best: Uint8Array | null = null;
  let bestScore = Infinity;
  let bestMask = 0;
  for (let mask = 0; mask < 8; mask++) {
    drawFormat(mask);
    const m = dark.slice();
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (!func[i] && qrMaskBit(mask, x, y)) m[i]! ^= 1;
      }
    let worst = 0;
    if (corner) {
      const hit = new Set<number>();
      for (let y = size - 8; y < size; y++)
        for (let x = size - 8; x < size; x++) {
          const i = y * size + x;
          const v = qrCornerAt(size, x, y);
          // The alignment pattern stays: decoders need it, measured (without it some codes did not read).
          if (func[i]) continue;
          if (wordAt[i]! >= 0 && m[i] !== v) hit.add(wordAt[i]!);
          m[i] = v;
        }
      const perBlock = new Array(nBlocks).fill(0);
      hit.forEach((w) => perBlock[blockOf[w]!]++);
      worst = Math.max(...perBlock);
      if (worst > tolerance) continue;
    }
    const s = qrPenalty(m, size) + worst * 20;
    if (s < bestScore) { bestScore = s; best = m; bestMask = mask; }
  }
  if (!best) return null;
  drawFormat(bestMask);
  // Re-apply the chosen format bits into the chosen matrix (function modules are mask independent otherwise).
  const fmt = dark;
  for (let i = 0; i < size * size; i++) if (func[i]) best[i] = fmt[i]!;
  if (corner)
    for (let y = size - 8; y < size; y++)
      for (let x = size - 8; x < size; x++) func[y * size + x] = 1;
  return { size, version: ver, level: QR_LEVELS[li]!, mask: bestMask, dark: best, func, corner };
}
// QR-END

/* ---------------------------------------------------------------- colour helpers */

type RGB = [number, number, number];

function parseColor(c: string, fallback: RGB): RGB {
  const s = (c || "").trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length === 3 || h.length === 4) h = h.split("").map((x) => x + x).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map((v) => parseFloat(v));
    if (p.length >= 3) return [p[0]!, p[1]!, p[2]!];
  }
  m = /^hsla?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map((v) => parseFloat(v));
    const h = (((p[0]! % 360) + 360) % 360) / 360, sat = p[1]! / 100, l = p[2]! / 100;
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, pp = 2 * l - q;
    const f = (t: number) => {
      t = (t + 1) % 1;
      const v = t < 1 / 6 ? pp + (q - pp) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp;
      return v * 255;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
  }
  return fallback;
}
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const luma = (c: RGB) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Side faces of a voxel: darker, with highlights kept (measured from the reference's lit cubes). */
const sideOf = (c: RGB): RGB => c.map((v) => v * (0.45 + 0.39 * Math.pow(clamp01((v - 90) / 146), 2))) as RGB;
/** Keeps a dark module readable against the light modules (scanners need contrast, even after a restyle). */
function scanDark(c: RGB, lightLuma: number): RGB {
  const limit = lightLuma - 44;
  const l = luma(c);
  return l <= limit ? c : (mixRGB(c, [0, 0, 0], clamp01((l - limit) / Math.max(1, l))) as RGB);
}

/** Small integer hash, stable across browsers. */
function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/* ---------------------------------------------------------------- scene */

type Palette = {
  deep: RGB; mid: RGB; light: RGB; grass: RGB; grassLight: RGB; moss: RGB; ground: RGB; soil: RGB; bark: RGB;
};

const FLOATS = 11; // pos 3, top 3, side 3, birth, death

type Scene = { n: number; count: number; data: Float32Array; keys: Map<number, number> };

/** Builds every voxel: the tile (one per module), the trunk and the canopy columns over dark modules. */
function buildScene(code: QRCode, pal: Palette): Scene {
  const n = code.size;
  const c = (n - 1) / 2;
  const groundL = luma(pal.ground);
  const R = 0.47 * n; // canopy footprint radius in modules
  const grow = Math.max(1, Math.pow(n / 29, 0.6)); // big codes get a taller canopy so it keeps its shape
  const midH = 15 * grow; // canopy middle height (voxels above the tile)
  const upH = 8.6 * grow; // dome height above the middle
  const downH = 4.5; // underside depth below the middle
  const out: number[] = [];
  const keys = new Map<number, number>();
  const push = (x: number, y: number, z: number, top: RGB, side: RGB) => {
    keys.set(((x + 64) * 256 + (y + 64)) * 512 + (z + 256), out.length / FLOATS);
    out.push(x - c, y + 0.5, z - c, top[0] / 255, top[1] / 255, top[2] / 255, side[0] / 255, side[1] / 255, side[2] / 255, -1e4, 0);
  };
  const greens = [pal.grass, mixRGB(pal.grass, pal.grassLight, 0.55), pal.grassLight, mixRGB(pal.grass, [0, 0, 0], 0.12)];
  // Trunk cells around the centre (two columns wide, notched like the reference trunk), with their heights.
  const ci = Math.round(c);
  const trunk = new Map<number, number>();
  for (const [dx, dz, th] of [[-1, -2, 9], [0, -2, 9], [0, -1, 10], [0, 0, 10], [-1, 0, 9], [-1, 1, 9], [0, 1, 9]] as Array<[number, number, number]>)
    trunk.set((ci + dx) * 1000 + ci + dz, th);
  for (let my = 0; my < n; my++)
    for (let mx = 0; mx < n; mx++) {
      const dark = code.dark[my * n + mx] === 1;
      const r = Math.hypot(mx - c, my - c) + (hash(mx, my, 3) - 0.5) * 0.9;
      const under = r <= R;
      const h0 = hash(mx, my, 1);
      // Tile voxel: its top is the module colour.
      let top: RGB;
      if (!dark) {
        const cover = clamp01((R + 1 - r) / 2);
        const shade = mixRGB(pal.ground, pal.soil, 0.18).map((v) => v * 0.975) as RGB;
        top = mixRGB(pal.ground, shade, clamp01(cover * 0.9 + (h0 - 0.5) * 0.15));
      } else if (under) {
        top = mixRGB(pal.soil, mixRGB(pal.soil, pal.grassLight, 0.45), h0 < 0.18 ? 0.75 : h0 < 0.4 ? 0.25 : 0);
      } else {
        const pick = hash(mx, my, 2);
        top = pick < 0.27 ? mixRGB(pal.moss, pal.grassLight, h0 * 0.15) : pick < 0.4 ? mixRGB(pal.moss, pal.grass, 0.4) : greens[Math.floor(h0 * 4)]!;
        top = scanDark(top, groundL);
      }
      push(mx, -1, my, top, sideOf(top));
      // Trunk.
      const tk = trunk.get(mx * 1000 + my);
      const barkTone = (z: number) => mixRGB(pal.bark, [0, 0, 0], hash(mx, my, 40 + z) * 0.3 - 0.1);
      if (tk) {
        for (let z = 0; z < tk; z++) {
          const col = barkTone(z);
          // A trunk top is only ever seen from straight above (through a light module or while the canopy pops):
          // it is light, like the tile, so it never reads as a dark module.
          const topCol = z === tk - 1 ? (dark ? pal.ground : top) : col;
          push(mx, z, my, topCol, sideOf(col));
        }
      }
      // Canopy column over each dark module inside the footprint: a rounded dome on top (superellipse
      // exponent 1.25) over a squared-off underside (exponent 3), fitted to the reference silhouette row by row.
      if (dark && under) {
        const q = clamp01(r / R);
        const eTop = Math.pow(1 - Math.pow(q, 1.25), 1 / 1.25);
        const eBot = Math.cbrt(1 - q * q * q);
        const topH = Math.round(midH + upH * eTop + (hash(mx, my, 5) - 0.5) * 2.4);
        let botH = Math.round(midH - downH * eBot + (hash(mx, my, 6) - 0.5) * 2.4);
        if (hash(mx, my, 7) < 0.12) botH -= 1 + Math.floor(hash(mx, my, 8) * 2);
        botH = Math.max(tk ? tk : 1, botH);
        const hi = Math.max(botH, topH);
        for (let z = botH; z <= hi; z++) {
          const u = hash(mx, my, 100 + z);
          const lift = (z - (midH - downH)) / (upH + downH);
          const t = clamp01(0.5 + (u - 0.5) * 1.05 + (lift - 0.5) * 0.3);
          const col = t < 0.5 ? mixRGB(pal.deep, pal.mid, t * 2) : mixRGB(pal.mid, pal.light, (t - 0.5) * 2);
          push(mx, z, my, z === hi ? scanDark(col, groundL) : col, sideOf(col));
        }
      }
    }
  return { n, count: out.length / FLOATS, data: new Float32Array(out), keys };
}

/* ---------------------------------------------------------------- WebGL renderer */

const VERT = `#version 300 es
in vec3 a_v; in vec3 a_n; in vec2 a_uv;
in vec3 i_pos; in vec3 i_top; in vec3 i_side; in vec2 i_life;
uniform vec3 u_r; uniform vec3 u_u; uniform vec3 u_d;
uniform vec2 u_px; uniform vec2 u_off; uniform float u_dz; uniform float u_t;
out vec3 v_col; out vec2 v_uv; out float v_side;
void main() {
  // u_t is the time since the last rebuild; i_life.x is a voxel's pop delay (or < -1000 when it is steady),
  // i_life.y is 1 for a voxel shrinking away.
  float s = 1.0;
  if (i_life.x > -1000.0) {
    float a = u_t - i_life.x;
    s = a <= 0.0 ? 0.0 : 1.0 - exp(-26.0 * a) * cos(30.0 * a);
  }
  if (i_life.y > 0.5) {
    float d = clamp(u_t / 0.1, 0.0, 1.0);
    s *= 1.0 - d * d;
  }
  vec3 p = i_pos + a_v * max(s, 0.0);
  gl_Position = vec4(dot(p, u_r) * u_px.x + u_off.x, dot(p, u_u) * u_px.y + u_off.y, dot(p, u_d) * u_dz, 1.0);
  bool top = a_n.y > 0.5;
  v_col = top ? i_top : i_side;
  v_side = top ? 0.0 : 1.0;
  v_uv = a_uv;
}`;
const FRAG = `#version 300 es
precision highp float;
in vec3 v_col; in vec2 v_uv; in float v_side;
out vec4 o;
void main() {
  vec2 e2 = min(v_uv, 1.0 - v_uv);
  float e = min(e2.x, e2.y);
  float w = fwidth(e) * 1.2;
  float line = 1.0 - smoothstep(0.02, 0.02 + w + 0.025, e);
  vec3 c = v_col * (1.0 - 0.14 * line * v_side);
  o = vec4(c, 1.0);
}`;
const SVERT = `#version 300 es
in vec2 a_q;
uniform vec3 u_r; uniform vec3 u_u; uniform vec3 u_d;
uniform vec2 u_px; uniform vec2 u_off; uniform float u_dz; uniform float u_y; uniform float u_rad;
out vec2 v_q;
void main() {
  vec3 p = vec3(a_q.x * u_rad, u_y, a_q.y * u_rad);
  v_q = a_q * u_rad;
  gl_Position = vec4(dot(p, u_r) * u_px.x + u_off.x, dot(p, u_u) * u_px.y + u_off.y, dot(p, u_d) * u_dz, 1.0);
}`;
const SFRAG = `#version 300 es
precision highp float;
in vec2 v_q; uniform float u_a; uniform float u_sig;
out vec4 o;
void main() {
  float a = u_a * exp(-dot(v_q, v_q) / (2.0 * u_sig * u_sig));
  o = vec4(0.0, 0.0, 0.0, a);
}`;

type Cam = { yaw: number; pitch: number; scale: number; ox: number; oy: number; shadow: number };

type Renderer = {
  setScene: (data: Float32Array, count: number) => void;
  draw: (w: number, h: number, cam: Cam, t: number) => void;
  dispose: () => void;
};

function makeRenderer(gl: WebGL2RenderingContext): Renderer | null {
  const compile = (vs: string, fs: string) => {
    const p = gl.createProgram();
    if (!p) return null;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as Array<[number, string]>) {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  };
  const prog = compile(VERT, FRAG);
  const sprog = compile(SVERT, SFRAG);
  if (!prog || !sprog) return null;
  // Unit cube without its bottom face: position, normal, face uv (u across, v up the side).
  const verts: number[] = [];
  const quad = (a: number[], b: number[], cc: number[], d: number[], nrm: number[]) => {
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const pts = [a, b, cc, d];
    for (const k of [0, 1, 2, 0, 2, 3]) verts.push(...pts[k]!, ...nrm, ...uv[k]!);
  };
  const h = 0.5;
  quad([-h, h, -h], [-h, h, h], [h, h, h], [h, h, -h], [0, 1, 0]);
  quad([-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [0, 0, 1]);
  quad([h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], [0, 0, -1]);
  quad([h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], [1, 0, 0]);
  quad([-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h], [-1, 0, 0]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  const attr = (name: string, size: number, stride: number, off: number, div: number) => {
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4);
    gl.vertexAttribDivisor(loc, div);
  };
  attr("a_v", 3, 8, 0, 0);
  attr("a_n", 3, 8, 3, 0);
  attr("a_uv", 2, 8, 6, 0);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ib);
  attr("i_pos", 3, FLOATS, 0, 1);
  attr("i_top", 3, FLOATS, 3, 1);
  attr("i_side", 3, FLOATS, 6, 1);
  attr("i_life", 2, FLOATS, 9, 1);
  gl.bindVertexArray(null);
  const svao = gl.createVertexArray();
  gl.bindVertexArray(svao);
  const sb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  const sl = gl.getAttribLocation(sprog, "a_q");
  gl.enableVertexAttribArray(sl);
  gl.vertexAttribPointer(sl, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const U = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);
  const u = { r: U(prog, "u_r"), u: U(prog, "u_u"), d: U(prog, "u_d"), px: U(prog, "u_px"), off: U(prog, "u_off"), dz: U(prog, "u_dz"), t: U(prog, "u_t") };
  const su = { r: U(sprog, "u_r"), u: U(sprog, "u_u"), d: U(sprog, "u_d"), px: U(sprog, "u_px"), off: U(sprog, "u_off"), dz: U(sprog, "u_dz"), y: U(sprog, "u_y"), rad: U(sprog, "u_rad"), a: U(sprog, "u_a"), sig: U(sprog, "u_sig") };
  let count = 0;
  return {
    setScene(data, n) {
      gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      count = n;
    },
    draw(w, hgt, cam, t) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      const r = [cy, 0, sy];
      const g = [sy, 0, -cy];
      const up = [g[0]! * sp, cp, g[2]! * sp];
      const dv = [g[0]! * cp, -sp, g[2]! * cp];
      const px = [(2 * cam.scale) / w, (2 * cam.scale) / hgt];
      const off = [(2 * cam.ox) / w - 1, 1 - (2 * cam.oy) / hgt];
      const dz = 1 / 120;
      if (cam.shadow > 0.001) {
        gl.useProgram(sprog);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform3fv(su.r, r); gl.uniform3fv(su.u, up); gl.uniform3fv(su.d, dv);
        gl.uniform2fv(su.px, px); gl.uniform2fv(su.off, off); gl.uniform1f(su.dz, dz);
        gl.disable(gl.CULL_FACE);
        gl.uniform1f(su.y, -17.6); gl.uniform1f(su.rad, 16); gl.uniform1f(su.a, 0.085 * cam.shadow); gl.uniform1f(su.sig, 4.5);
        gl.bindVertexArray(svao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      gl.useProgram(prog);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.uniform3fv(u.r, r); gl.uniform3fv(u.u, up); gl.uniform3fv(u.d, dv);
      gl.uniform2fv(u.px, px); gl.uniform2fv(u.off, off); gl.uniform1f(u.dz, dz); gl.uniform1f(u.t, t);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, count);
      gl.bindVertexArray(null);
    },
    dispose() {
      gl.deleteBuffer(vb); gl.deleteBuffer(ib); gl.deleteBuffer(sb);
      gl.deleteVertexArray(vao); gl.deleteVertexArray(svao);
      gl.deleteProgram(prog); gl.deleteProgram(sprog);
    },
  };
}

/* ---------------------------------------------------------------- motion */

const DEG = Math.PI / 180;
const ISO_YAW = 45 * DEG;
const ISO_PITCH = 31.9 * DEG;
const FLIP_IN = 0.5; // seconds, tree to code
const FLIP_OUT = 0.5; // seconds, code to tree
/** Fast start, long settle, measured on the reference flip; the way back starts a little softer. */
const easeFlip = (x: number, back: boolean) => 1 - Math.pow(1 - x, back ? 1.9 : 3);

// Demo: flip to the code, back, type a path, flip, delete it, flip back. Times in seconds inside a 10 s loop.
const DEMO_PERIOD = 10;
const DEMO_PATH = "/c/voxel-qr";
type DemoState = { text: number; code: boolean; flipAt: number; typeAt: number };
function demoAt(t: number): DemoState {
  const typeStart = 2.3, typeStep = 0.18, delStart = 6.0, delStep = 0.12;
  let typed = 0;
  let typeAt = -1;
  for (let i = 0; i < DEMO_PATH.length; i++) {
    const at = typeStart + i * typeStep;
    if (t >= at) { typed = i + 1; typeAt = at; }
  }
  for (let i = 0; i < DEMO_PATH.length; i++) {
    const at = delStart + i * delStep;
    if (t >= at) { typed = DEMO_PATH.length - i - 1; typeAt = at; }
  }
  const flips = [0.55, 1.55, 4.75, 8.1];
  let code = false;
  let flipAt = -10;
  for (const f of flips) if (t >= f) { code = !code; flipAt = f; }
  return { text: typed, code, flipAt, typeAt };
}

/* ---------------------------------------------------------------- component */

const LAYOUT = {
  w: 884, h: 900, // virtual stage in reference pixels
  isoY: 450, codeY: 396, // tile centre in the tree view, code centre in the code view
  fieldTop: 772, fieldH: 122, fieldW: 830, fieldR: 30, fieldPad: 40, fieldFont: 34,
};

export function VoxelQR({
  value,
  defaultValue = "https://studios.lou15.com",
  onValueChange,
  view,
  defaultView = "tree",
  onViewChange,
  onEncode,
  level = "M",
  cornerSquare = true,
  showInput = true,
  placeholder = "Paste a link",
  inputLabel = "Link to encode",
  demo = false,
  background = "#f6f6f6",
  blossomDeep = "#c4549b",
  blossom = "#d47fb6",
  blossomLight = "#e1a2ca",
  grass = "#5cc64a",
  grassLight = "#86d870",
  moss = "#c2c389",
  ground = "#ededeb",
  soil = "#d9d1b5",
  bark = "#855535",
  fieldColor = "#fdfdfd",
  textColor = "#0a0a0a",
  accent = "#34a853",
  font = "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Segoe UI\", Inter, system-ui, sans-serif",
  className,
  style,
}: VoxelQRProps) {
  const [innerValue, setInnerValue] = React.useState(defaultValue);
  const [innerView, setInnerView] = React.useState(defaultView as "tree" | "code");
  const [demoText, setDemoText] = React.useState(-1 as number);
  const [demoView, setDemoView] = React.useState(null as "tree" | "code" | null);
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  const [glOk, setGlOk] = React.useState(true);
  const [focused, setFocused] = React.useState(false);
  const [sceneFocus, setSceneFocus] = React.useState(false);
  const [reduced, setReduced] = React.useState(false);

  const baseText = value !== undefined ? value : innerValue;
  const text = demo && demoText >= 0 ? baseText + DEMO_PATH.slice(0, demoText) : baseText;
  const curView = demo && demoView ? demoView : view !== undefined ? view : innerView;

  const rootRef = React.useRef(null as (HTMLDivElement) | null);
  const canvasRef = React.useRef(null as (HTMLCanvasElement) | null);
  const flatRef = React.useRef(null as (HTMLCanvasElement) | null);
  const liveRef = React.useRef(null as (HTMLDivElement) | null);

  const palette = React.useMemo(() => {
    const g = parseColor(ground, [237, 237, 235]);
    const gl = luma(g) < 205 ? (mixRGB(g, [255, 255, 255], (205 - luma(g)) / Math.max(1, 255 - luma(g))) as RGB) : g;
    return {
      deep: parseColor(blossomDeep, [196, 84, 155]),
      mid: parseColor(blossom, [212, 127, 182]),
      light: parseColor(blossomLight, [225, 162, 202]),
      grass: parseColor(grass, [92, 198, 74]),
      grassLight: parseColor(grassLight, [134, 216, 112]),
      moss: parseColor(moss, [194, 195, 137]),
      ground: gl,
      soil: parseColor(soil, [217, 209, 181]),
      bark: parseColor(bark, [133, 85, 53]),
    };
  }, [blossomDeep, blossom, blossomLight, grass, grassLight, moss, ground, soil, bark]);

  const code = React.useMemo(() => {
    try {
      return encodeQR(text, level, cornerSquare);
    } catch {
      return encodeQR(text.slice(0, 1200), "L", false);
    }
  }, [text, level, cornerSquare]);

  React.useEffect(() => {
    if (!onEncode) return;
    const rows: number[][] = [];
    for (let y = 0; y < code.size; y++) rows.push(Array.from(code.dark.slice(y * code.size, (y + 1) * code.size)));
    onEncode({ version: code.version, size: code.size, level: code.level, modules: rows });
  }, [code, onEncode]);

  // Mutable animation state, read by the frame loop.
  const st = React.useRef({
    now: 0,
    flipFrom: curView === "code" ? 1 : 0,
    flipTo: curView === "code" ? 1 : 0,
    flipStart: -100,
    flipDur: FLIP_IN,
    yawOff: 0, yawVel: 0, yawTarget: 0,
    pitchOff: 0, pitchVel: 0,
    dragging: false,
    lastX: 0, lastY: 0, downX: 0, downY: 0, downT: 0, moved: 0,
    scene: null as Scene | null,
    pending: [] as Array<{ data: Float32Array; until: number }>,
    dirty: true,
    visible: true,
    demoT0: -1,
    pendingFlip: false,
    popUntil: -100,
    epoch: -100,
    epochPending: false,
  });

  // Layout: the stage scales to fit; the field keeps a readable floor.
  const k = size.w > 0 ? Math.min(size.w / LAYOUT.w, size.h / LAYOUT.h) : 0.5;
  const stageW = LAYOUT.w * k;
  const stageH = LAYOUT.h * k;
  const stageX = (size.w - stageW) / 2;
  const stageY = (size.h - stageH) / 2;

  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (Math.abs(s.w - r.width) > 0.5 || Math.abs(s.h - r.height) > 0.5 ? { w: r.width, h: r.height } : s));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on); };
  }, []);

  // Rebuild the voxels when the code or palette changes; new voxels pop in, removed ones shrink out.
  const rendererRef = React.useRef(null as Renderer | null);
  React.useEffect(() => {
    const s = st.current;
    const next = buildScene(code, palette);
    const prev = s.scene;
    s.pending = [];
    s.epochPending = true;
    if (prev && !reduced && prev.n === next.n) {
      const gone: number[] = [];
      prev.keys.forEach((idx, key) => {
        if (!next.keys.has(key)) gone.push(idx);
      });
      next.keys.forEach((idx, key) => {
        if (!prev.keys.has(key)) {
          const y = next.data[idx * FLOATS + 1]!;
          if (y > 0) next.data[idx * FLOATS + 9] = y * 0.002;
        }
      });
      if (gone.length) {
        const extra = new Float32Array((next.count + gone.length) * FLOATS);
        extra.set(next.data);
        gone.forEach((idx, j) => {
          const o = (next.count + j) * FLOATS;
          extra.set(prev.data.subarray(idx * FLOATS, idx * FLOATS + FLOATS), o);
          extra[o + 9] = -1e4;
          extra[o + 10] = 1;
        });
        s.pending.push({ data: next.data, until: 0.12 });
        s.scene = { ...next, data: extra, count: next.count + gone.length };
      } else s.scene = next;
    } else if (prev && !reduced) {
      // A new version changes the grid: the whole scene pops in.
      for (let i = 0; i < next.count; i++) {
        const y = next.data[i * FLOATS + 1]!;
        if (y > 0) next.data[i * FLOATS + 9] = y * 0.002;
      }
      s.scene = next;
    } else s.scene = next;
    rendererRef.current?.setScene(s.scene.data, s.scene.count);
    s.dirty = true;
  }, [code, palette, reduced]);

  // View changes start the camera flip on the next frame.
  const prevView = React.useRef(curView);
  React.useEffect(() => {
    if (prevView.current === curView) return;
    prevView.current = curView;
    const s = st.current;
    const p = flipProgress(s, s.now);
    s.flipFrom = p;
    s.flipTo = curView === "code" ? 1 : 0;
    s.flipDur = propsRef.current.reduced ? 0.001 : (curView === "code" ? FLIP_IN : FLIP_OUT) * Math.max(0.35, Math.abs(s.flipTo - p));
    s.pendingFlip = true;
    if (curView === "code") {
      // The code always lands upright: unwind any turn the tree was given.
      const a = ((s.yawOff % 360) + 540) % 360 - 180;
      s.yawOff = a;
      s.yawTarget = 0;
    }
    s.dirty = true;
    const live = liveRef.current;
    if (live) live.textContent = curView === "code" ? "Showing the flat QR code" : "Showing the voxel tree";
  }, [curView]);

  React.useEffect(() => {
    const live = liveRef.current;
    if (!live || demo) return;
    const id = window.setTimeout(() => { live.textContent = `QR code updated, version ${code.version}`; }, 700);
    return () => window.clearTimeout(id);
  }, [code, demo]);

  // WebGL setup.
  React.useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = cv.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null;
    } catch {
      gl = null;
    }
    const r = gl ? makeRenderer(gl) : null;
    if (!r) { setGlOk(false); return; }
    rendererRef.current = r;
    const s = st.current;
    if (s.scene) r.setScene(s.scene.data, s.scene.count);
    s.dirty = true;
    const lost = (e: Event) => { e.preventDefault(); setGlOk(false); };
    cv.addEventListener("webglcontextlost", lost);
    return () => {
      cv.removeEventListener("webglcontextlost", lost);
      r.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Frame loop: runs while something moves, the demo plays or the scene is dirty; sleeps offscreen.
  const sizeRef = React.useRef({ w: 0, h: 0, k: 0.5, sx: 0, sy: 0 });
  sizeRef.current = { w: size.w, h: size.h, k, sx: stageX, sy: stageY };
  const propsRef = React.useRef({ demo, reduced, onViewChange });
  propsRef.current = { demo, reduced, onViewChange };
  const codeRef = React.useRef(code);
  codeRef.current = code;

  React.useEffect(() => {
    let raf = 0;
    let running = true;
    const s = st.current;
    const el = rootRef.current;
    let onScreen = true;
    const io = typeof IntersectionObserver !== "undefined" && el
      ? new IntersectionObserver((es) => { onScreen = es[0]?.isIntersecting ?? true; if (onScreen) kick(); })
      : null;
    if (io && el) io.observe(el);
    const vis = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", vis);
    const frame = (ms: number) => {
      raf = 0;
      if (!running) return;
      const t = ms / 1000;
      const dt = s.now > 0 ? Math.min(0.05, Math.max(0, t - s.now)) : 0.016;
      s.now = t;
      const P = propsRef.current;
      let busy = false;
      // Demo script.
      if (P.demo && !P.reduced) {
        if (s.demoT0 < 0) s.demoT0 = t;
        const lt = (t - s.demoT0) % DEMO_PERIOD;
        const d = demoAt(lt);
        setDemoText((v) => (v === d.text ? v : d.text));
        setDemoView((v) => (v === (d.code ? "code" : "tree") ? v : d.code ? "code" : "tree"));
        busy = true;
      }
      if (s.pendingFlip) {
        s.pendingFlip = false;
        s.flipStart = t - dt * 0.5;
      }
      if (s.epochPending) {
        // Pops and shrinks are timed from the first frame after a rebuild.
        s.epochPending = false;
        s.epoch = t;
        s.popUntil = t + 0.5;
      }
      // Springs for drag turns.
      if (!s.dragging) {
        const kS = 60, dS = 2 * Math.sqrt(kS) * 0.78;
        const a = (s.yawTarget - s.yawOff) * kS - s.yawVel * dS;
        s.yawVel += a * dt;
        s.yawOff += s.yawVel * dt;
        const ap = -s.pitchOff * 90 - s.pitchVel * 2 * Math.sqrt(90) * 0.8;
        s.pitchVel += ap * dt;
        s.pitchOff += s.pitchVel * dt;
        if (Math.abs(s.yawTarget - s.yawOff) < 0.02 && Math.abs(s.yawVel) < 0.05) { s.yawOff = s.yawTarget; s.yawVel = 0; } else busy = true;
        if (Math.abs(s.pitchOff) < 0.02 && Math.abs(s.pitchVel) < 0.05) { s.pitchOff = 0; s.pitchVel = 0; } else busy = true;
      } else busy = true;
      const p = flipProgress(s, t);
      if (t < s.flipStart + s.flipDur + 0.02) busy = true;
      while (s.pending.length && t - s.epoch > s.pending[0]!.until) {
        const nx = s.pending.shift()!;
        if (s.scene) {
          s.scene = { ...s.scene, data: nx.data, count: nx.data.length / FLOATS };
          rendererRef.current?.setScene(s.scene.data, s.scene.count);
        }
      }
      if (s.pending.length || t < s.popUntil) busy = true;
      const R = rendererRef.current;
      const cv = canvasRef.current;
      const Z = sizeRef.current;
      if (R && cv && Z.w > 0) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = Math.round(Z.w * dpr), H = Math.round(Z.h * dpr);
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        const n = codeRef.current.size;
        const e = p;
        const sIso = 17.37 * Math.min(1, 760 / (n * Math.SQRT2 * 17.37));
        const sQr = 22.7 * Math.min(1, 690 / (n * 22.7));
        const cam: Cam = {
          yaw: ISO_YAW * (1 - e) + (s.yawOff * DEG),
          pitch: Math.min(90 * DEG, ISO_PITCH * (1 - e) + 90 * DEG * e + s.pitchOff * DEG * (1 - e * 0.6)),
          scale: (sIso + (sQr - sIso) * e) * Z.k,
          ox: Z.w / 2,
          oy: Z.sy + (LAYOUT.isoY + (LAYOUT.codeY - LAYOUT.isoY) * e) * Z.k,
          shadow: 1 - clamp01(e * 1.6),
        };
        R.draw(Z.w, Z.h, cam, t - s.epoch);
      }
      if (!P.reduced && (busy || s.dirty) && onScreen && !document.hidden) {
        s.dirty = false;
        raf = requestAnimationFrame(frame);
      } else s.dirty = false;
    };
    const kick = () => { if (!raf && running) raf = requestAnimationFrame(frame); };
    (s as unknown as { kick: () => void }).kick = kick;
    kick();
    return () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const kick = () => {
    st.current.dirty = true;
    const f = (st.current as unknown as { kick?: () => void }).kick;
    if (f) f();
  };
  React.useEffect(() => { kick(); });

  // Flat fallback when WebGL 2 is missing: the code itself, always scannable.
  React.useEffect(() => {
    if (glOk) return;
    const cv = flatRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const n = code.size;
    const px = Math.max(2, Math.floor((Math.min(stageW, stageH * 0.75) * 0.74 * Math.min(2, window.devicePixelRatio || 1)) / n));
    cv.width = cv.height = n * px;
    const sc = buildScene(code, palette);
    const tops = new Map<number, RGB>();
    for (let i = 0; i < sc.count; i++) {
      const o = i * FLOATS;
      const x = Math.round(sc.data[o]! + (n - 1) / 2), z = Math.round(sc.data[o + 2]! + (n - 1) / 2);
      tops.set(z * n + x, [sc.data[o + 3]! * 255, sc.data[o + 4]! * 255, sc.data[o + 5]! * 255]);
    }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const c = tops.get(y * n + x) || palette.ground;
        ctx.fillStyle = `rgb(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0})`;
        ctx.fillRect(x * px, y * px, px, px);
      }
  }, [glOk, code, palette, stageW, stageH]);

  const setText = (v: string) => {
    if (value === undefined) setInnerValue(v);
    onValueChange?.(v);
  };
  const flip = () => {
    const next = curView === "code" ? "tree" : "code";
    if (view === undefined) setInnerView(next);
    onViewChange?.(next);
  };

  // Pointer: drag turns the scene with weight, a tap flips it.
  const onPointerDown = (e: React.PointerEvent) => {
    const s = st.current;
    s.dragging = true;
    s.lastX = s.downX = e.clientX;
    s.lastY = s.downY = e.clientY;
    s.downT = performance.now();
    s.moved = 0;
    s.yawVel = 0;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    kick();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s.dragging) return;
    const dx = e.clientX - s.lastX, dy = e.clientY - s.lastY;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    s.moved = Math.max(s.moved, Math.hypot(e.clientX - s.downX, e.clientY - s.downY));
    const per = 0.45 / Math.max(0.4, k);
    s.yawOff -= dx * per;
    s.yawVel = (-dx * per) / 0.016;
    s.pitchOff = Math.max(-14, Math.min(14, s.pitchOff + dy * 0.12));
    s.pitchVel = 0;
    kick();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s.dragging) return;
    s.dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    if (s.moved < 6 && performance.now() - s.downT < 500) {
      s.yawVel = 0;
      flip();
    } else if (curView === "code") {
      s.yawTarget = 0;
    } else {
      // Fling: settle on the nearest quarter turn in the direction of travel.
      const proj = s.yawOff + Math.max(-120, Math.min(120, s.yawVel * 0.12));
      s.yawTarget = Math.round(proj / 90) * 90;
    }
    kick();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const s = st.current;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      flip();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const dir = e.key === "ArrowLeft" ? 1 : -1;
      if (curView === "code") { s.yawVel += dir * 160; s.yawTarget = 0; }
      else s.yawTarget = Math.round(s.yawTarget / 90) * 90 + dir * 90;
      kick();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      s.pitchVel += e.key === "ArrowUp" ? -60 : 60;
      kick();
    }
  };

  // Field geometry and the demo caret.
  const fW = Math.min(LAYOUT.fieldW * k, size.w - 24);
  const fH = Math.max(40, LAYOUT.fieldH * k);
  const fS = Math.max(12, LAYOUT.fieldFont * k);
  const fPad = Math.max(12, LAYOUT.fieldPad * k);
  const fTop = stageY + LAYOUT.fieldTop * k + (LAYOUT.fieldH * k - fH) / 2;
  const caretX = React.useMemo(() => {
    if (typeof document === "undefined") return 0;
    const c = document.createElement("canvas").getContext("2d");
    if (!c) return 0;
    c.font = `${fS}px ${font}`;
    return c.measureText(text).width;
  }, [text, fS, font]);
  const showCaret = demo && !focused;

  const sceneH = (showInput ? LAYOUT.fieldTop - 20 : LAYOUT.h) * k;

  return (
    <div
      ref={rootRef}
      className={className}
      role="group"
      aria-label="Voxel QR code"
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 360,
        overflow: "hidden",
        background,
        fontFamily: font,
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
    >
      <style>{`
        @keyframes vqr-blink { 0%, 45% { opacity: 1 } 55%, 100% { opacity: 0 } }
        .vqr-input::placeholder { color: ${textColor}; opacity: 0.38 }
        .vqr-scene:focus-visible { outline: none }
      `}</style>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: glOk ? "block" : "none", pointerEvents: "none" }}
      />
      {!glOk && (
        <canvas
          ref={flatRef}
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "50%",
            top: stageY + LAYOUT.codeY * k,
            width: Math.min(stageW, stageH * 0.75) * 0.74,
            height: Math.min(stageW, stageH * 0.75) * 0.74,
            transform: `translate(-50%, -50%) rotate(${curView === "code" ? 0 : 45}deg) scale(${curView === "code" ? 1 : 0.8}, ${curView === "code" ? 1 : 0.42})`,
            transition: reduced ? "none" : "transform 0.45s cubic-bezier(.65,0,.35,1)",
            imageRendering: "pixelated",
          }}
        />
      )}
      <div
        className="vqr-scene"
        role="button"
        tabIndex={0}
        aria-pressed={curView === "code"}
        aria-label={curView === "code" ? `QR code for ${text}. Press to show the tree` : `Voxel tree on a QR code for ${text}. Press to show the flat code`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onFocus={() => setSceneFocus(true)}
        onBlur={() => setSceneFocus(false)}
        style={{
          position: "absolute",
          left: stageX + stageW * 0.14,
          top: stageY + 10 * k,
          width: stageW * 0.72,
          height: sceneH,
          cursor: "grab",
          touchAction: "none",
          borderRadius: 24 * k,
          boxShadow: sceneFocus ? `0 0 0 ${Math.max(2, 3 * k)}px ${accent}` : "none",
          outline: "none",
        }}
      />
      {showInput && (
        <label
          style={{
            position: "absolute",
            left: (size.w - fW) / 2,
            top: fTop,
            width: fW,
            height: fH,
            borderRadius: Math.max(10, LAYOUT.fieldR * k),
            background: fieldColor,
            boxShadow: focused ? `0 0 0 ${Math.max(2, 3 * k)}px ${accent}` : "none",
            transition: reduced ? "none" : "box-shadow 0.2s",
            display: "block",
            cursor: "text",
          }}
        >
          <input
            className="vqr-input"
            type="url"
            inputMode="url"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            aria-label={inputLabel}
            placeholder={placeholder}
            value={text}
            maxLength={1200}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              boxSizing: "border-box",
              padding: `0 ${fPad}px`,
              border: 0,
              outline: "none",
              background: "transparent",
              color: textColor,
              caretColor: accent,
              font: `400 ${fS}px ${font}`,
              letterSpacing: "-0.01em",
            }}
          />
          {showCaret && (
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: fPad + Math.min(caretX, fW - fPad * 2) + 1,
                top: (fH - fS * 1.25) / 2,
                width: Math.max(2, 2.6 * k),
                height: fS * 1.25,
                borderRadius: 2,
                background: accent,
                animation: reduced ? "none" : "vqr-blink 1s steps(1) infinite",
              }}
            />
          )}
        </label>
      )}
      <div ref={liveRef} aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }} />
    </div>
  );
}

type FlipState = { flipFrom: number; flipTo: number; flipStart: number; flipDur: number; pendingFlip?: boolean };
function rawFlip(s: FlipState, t: number): number {
  if (s.pendingFlip) return 0;
  return clamp01((t - s.flipStart) / Math.max(0.001, s.flipDur));
}
/** Eased flip position: 0 is the tree view, 1 the code view. */
function flipProgress(s: FlipState, t: number): number {
  return s.flipFrom + (s.flipTo - s.flipFrom) * easeFlip(rawFlip(s, t), s.flipTo < s.flipFrom);
}

export default VoxelQR;
