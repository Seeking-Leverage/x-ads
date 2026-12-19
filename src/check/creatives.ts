import { readFileSync, existsSync, statSync } from "node:fs";
import { extname } from "node:path";

const SUPPORTED_RATIOS: Array<{ label: string; value: number }> = [
  { label: "1:1", value: 1 },
  { label: "1.91:1", value: 1.91 },
  { label: "16:9", value: 16 / 9 },
  { label: "9:16", value: 9 / 16 },
  { label: "4:5", value: 4 / 5 },
  { label: "2:3", value: 2 / 3 },
];

export function postCopyLength(text: string): number {
  const urls = text.match(/https?:\/\/[^\s]+/g) ?? [];
  let length = [...text].length;
  for (const url of urls) {
    length = length - [...url].length + 23;
  }
  return length;
}

export function nearestRatio(width: number, height: number): { label: string; delta: number } {
  const ratio = width / height;
  let best = SUPPORTED_RATIOS[0];
  let delta = Math.abs(ratio - best.value);
  for (const candidate of SUPPORTED_RATIOS) {
    const next = Math.abs(ratio - candidate.value);
    if (next < delta) {
      best = candidate;
      delta = next;
    }
  }
  return { label: best.label, delta };
}

export function readImageSize(path: string): { width: number; height: number; format: "png" | "jpeg" } | null {
  const buf = readFileSync(path);
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: "png" };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const size = buf.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xc3) {
        return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7), format: "jpeg" };
      }
      offset += 2 + size;
    }
  }
  return null;
}

export function inspectImage(path: string): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!existsSync(path)) {
    return { ok: false, errors: [`Image file is missing: ${path}`], warnings };
  }
  const ext = extname(path).toLowerCase();
  if (![".png", ".jpg", ".jpeg"].includes(ext)) {
    errors.push(`Image must be PNG or JPEG: ${path}`);
  }
  const bytes = statSync(path).size;
  if (bytes > 5 * 1024 * 1024) {
    errors.push(`Image exceeds 5 MB: ${path}`);
  } else if (bytes > 3 * 1024 * 1024) {
    warnings.push(`Card images are documented at 3 MB or less: ${path}`);
  }
  const size = readImageSize(path);
  if (!size) {
    errors.push(`Could not read image dimensions: ${path}`);
  } else {
    const match = nearestRatio(size.width, size.height);
    if (match.delta > 0.03) {
      errors.push(
        `Image aspect ratio ${size.width}x${size.height} is not a supported ratio (1:1, 1.91:1, 16:9, 9:16, 4:5, 2:3)`,
      );
    }
    if (size.width < 800) {
      warnings.push(`Card images are documented at a minimum width of 800px: ${path}`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}
