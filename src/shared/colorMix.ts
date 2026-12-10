export interface PaintMixInput {
  red: number; // 0..100
  yellow: number; // 0..100
  blue: number; // 0..100
  white: number; // 0..100
  black: number; // 0..100
}

export interface RgbMixInput {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0').toUpperCase();
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { r: 100, g: 116, b: 139 };
  }
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function isColorLight(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58;
}

function trilinearLerp(
  tR: number,
  tY: number,
  tB: number,
  c000: readonly [number, number, number],
  c100: readonly [number, number, number],
  c010: readonly [number, number, number],
  c001: readonly [number, number, number],
  c110: readonly [number, number, number],
  c101: readonly [number, number, number],
  c011: readonly [number, number, number],
  c111: readonly [number, number, number]
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const x00 = c000[i] * (1 - tR) + c100[i] * tR;
    const x10 = c010[i] * (1 - tR) + c110[i] * tR;
    const x01 = c001[i] * (1 - tR) + c101[i] * tR;
    const x11 = c011[i] * (1 - tR) + c111[i] * tR;
    const y0 = x00 * (1 - tY) + x10 * tY;
    const y1 = x01 * (1 - tY) + x11 * tY;
    out[i] = y0 * (1 - tB) + y1 * tB;
  }
  return out;
}

/**
 * Mixes classroom paint colors (Rood, Geel, Blauw, Wit, Zwart) using
 * RYB subtractive cube interpolation so Red + Yellow = Orange and Yellow + Blue = Green.
 */
export function mixPaintColors(input: PaintMixInput): string {
  const red = clamp(input.red, 0, 100);
  const yellow = clamp(input.yellow, 0, 100);
  const blue = clamp(input.blue, 0, 100);
  const white = clamp(input.white, 0, 100);
  const black = clamp(input.black, 0, 100);

  const totalPigment = red + yellow + blue;
  const totalAll = totalPigment + white + black;

  if (totalAll <= 0) {
    return '#F8FAFC';
  }

  let baseRgb: [number, number, number];
  if (totalPigment <= 0) {
    // Only white and black
    const ratioBlack = black / (white + black);
    const val = 255 * (1 - ratioBlack) + 15 * ratioBlack;
    return rgbToHex(val, val, val);
  } else {
    const maxPigment = Math.max(red, yellow, blue);
    const tR = red / maxPigment;
    const tY = yellow / maxPigment;
    const tB = blue / maxPigment;

    baseRgb = trilinearLerp(
      tR,
      tY,
      tB,
      [255, 255, 255], // none
      [228, 28, 56], // pure red
      [250, 212, 16], // pure yellow
      [30, 96, 235], // pure blue
      [244, 114, 18], // red + yellow = orange
      [142, 46, 206], // red + blue = purple
      [22, 168, 76], // yellow + blue = green
      [112, 80, 56] // all three = warm brown
    );
  }

  // Apply white tint and black shade proportional to total mixture
  const tintWeight = white / totalAll;
  const shadeWeight = black / totalAll;
  const pigmentWeight = totalPigment / totalAll;

  const r = baseRgb[0] * pigmentWeight + 255 * tintWeight + 14 * shadeWeight;
  const g = baseRgb[1] * pigmentWeight + 255 * tintWeight + 18 * shadeWeight;
  const b = baseRgb[2] * pigmentWeight + 255 * tintWeight + 28 * shadeWeight;

  return rgbToHex(r, g, b);
}

export function mixRgbColors(input: RgbMixInput): string {
  return rgbToHex(input.r, input.g, input.b);
}

/**
 * Computes perceptual color similarity percentage (0..100) between two #RRGGBB hex colors.
 */
export function computeColorMatchPercent(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const rMean = (a.r + b.r) / 2;
  const dR = a.r - b.r;
  const dG = a.g - b.g;
  const dB = a.b - b.b;

  // Weighted perceptual RGB distance (max distance ~764.8)
  const dist = Math.sqrt(
    (2 + rMean / 256) * dR * dR +
      4 * dG * dG +
      (2 + (255 - rMean) / 256) * dB * dB
  );
  const maxDist = Math.sqrt((2 + 127.5 / 256) * 255 * 255 + 4 * 255 * 255 + (2 + 127.5 / 256) * 255 * 255);
  const ratio = 1 - clamp(dist / maxDist, 0, 1);
  return Math.round(ratio * 100);
}

export const EMPTY_PAINT_MIX: PaintMixInput = {
  red: 0,
  yellow: 0,
  blue: 0,
  white: 0,
  black: 0,
};

export const EMPTY_RGB_MIX: RgbMixInput = {
  r: 0,
  g: 0,
  b: 0,
};

export function addPaintScoop(
  current: PaintMixInput,
  key: keyof PaintMixInput,
  step = 25
): PaintMixInput {
  return {
    ...current,
    [key]: clamp(current[key] + step, 0, 100),
  };
}

export function removePaintScoop(
  current: PaintMixInput,
  key: keyof PaintMixInput,
  step = 25
): PaintMixInput {
  return {
    ...current,
    [key]: clamp(current[key] - step, 0, 100),
  };
}

export function addRgbScoop(
  current: RgbMixInput,
  key: keyof RgbMixInput,
  step = 85
): RgbMixInput {
  return {
    ...current,
    [key]: clamp(current[key] + step, 0, 255),
  };
}

export function removeRgbScoop(
  current: RgbMixInput,
  key: keyof RgbMixInput,
  step = 85
): RgbMixInput {
  return {
    ...current,
    [key]: clamp(current[key] - step, 0, 255),
  };
}
