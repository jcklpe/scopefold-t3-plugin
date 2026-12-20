interface GlyphInk {
  x: number;
  y: number;
  right: number;
  strokeWidth: number;
  fontAscent: number;
}

const scale = 6;

export function createGlyphMeasurer() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const cache = new Map<string, GlyphInk | null>();

  return (character: string, style: CSSStyleDeclaration) => {
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const key = font + ":" + character;
    if (!cache.has(key)) cache.set(key, context ? measureInk(context, character, font, parseFloat(style.fontSize)) : null);
    return cache.get(key) ?? null;
  };
}

function measureInk(context: CanvasRenderingContext2D, character: string, font: string, size: number): GlyphInk | null {
  if (!(size > 0 && size <= 128)) return null;
  const penX = Math.ceil(size) + 2;
  const baseline = Math.ceil(size * 1.5) + 2;
  const width = (penX + Math.ceil(size) + 2) * scale;
  const height = (baseline + Math.ceil(size * 0.5) + 2) * scale;

  context.canvas.width = width;
  context.canvas.height = height;
  context.scale(scale, scale);
  context.font = font;
  context.fillText(character, penX, baseline);
  const metrics = context.measureText(character);
  const startX = Math.max(0, Math.floor((penX - metrics.actualBoundingBoxLeft - 1) * scale));
  const endX = Math.min(width, Math.ceil((penX + metrics.actualBoundingBoxRight + 1) * scale));
  const startY = Math.max(0, Math.floor((baseline + metrics.actualBoundingBoxDescent - size * 0.2) * scale));
  const endY = Math.min(height, Math.ceil((baseline + metrics.actualBoundingBoxDescent + 1) * scale));
  if (endX <= startX || endY <= startY) return null;

  const pixels = context.getImageData(startX, startY, endX - startX, endY - startY);
  const alpha = (x: number, y: number) => pixels.data[(y * pixels.width + x) * 4 + 3]! / 255;
  const sections: { y: number; left: number; width: number }[] = [];
  for (let y = 0; y < pixels.height; y++) {
    let left = pixels.width;
    let right = -1;
    for (let x = 0; x < pixels.width; x++) {
      if (alpha(x, y) < 0.56) continue;
      left = Math.min(left, x);
      right = x;
    }
    if (right >= left) sections.push({ y, left, width: right - left + 1 });
  }
  if (!sections.length) return null;

  // Find the lower terminal, then use its coverage to align the guide with the center of the ink.
  const widest = Math.max(...sections.map(section => section.width));
  const terminal = sections.filter(section => section.width >= widest * 0.9);
  const left = Math.min(...terminal.map(section => section.left));
  const centerY = terminal.reduce((sum, section) => sum + section.y, 0) / terminal.length;
  const sampleX = left + Math.floor(widest / 2);
  let weight = 0;
  let moment = 0;
  for (let y = Math.max(0, Math.floor(centerY) - 2 * scale); y <= Math.min(pixels.height - 1, Math.ceil(centerY) + 2 * scale); y++) {
    const coverage = alpha(sampleX, y);
    weight += coverage;
    moment += (y + 0.5) * coverage;
  }
  if (!weight) return null;
  return {
    x: (startX + left) / scale - penX + 0.65,
    y: (startY + moment / weight) / scale - baseline,
    right: metrics.actualBoundingBoxRight,
    strokeWidth: Math.max(0.65, Math.min(2, weight / scale)),
    fontAscent: metrics.fontBoundingBoxAscent,
  };
}
