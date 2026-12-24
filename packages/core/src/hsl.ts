// A colour as hue, strength and brightness, which people can move one by one.

export interface Hsl {
  /** From 0 to 360. */
  hue: number;
  /** From 0 to 100. */
  strength: number;
  brightness: number;
}

export function toHsl(color: string): Hsl {
  const [r, g, b] = color.match(/[0-9a-f]{2}/gi)!.map((part) => Number.parseInt(part, 16) / 255) as [number, number, number];
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [spread, middle] = [most - least, (most + least) / 2];
  const hue = spread === 0 ? 0 : most === r ? ((g - b) / spread) % 6 : most === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return {
    hue: Math.round((hue * 60 + 360) % 360),
    strength: spread === 0 ? 0 : Math.round((spread / (1 - Math.abs(2 * middle - 1))) * 100),
    brightness: Math.round(middle * 100),
  };
}

export function toHex({ hue, strength, brightness }: Hsl): string {
  const [s, l] = [strength / 100, brightness / 100];
  const part = (n: number) => {
    const at = (n + hue / 30) % 12;
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(at - 3, 9 - at, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}
