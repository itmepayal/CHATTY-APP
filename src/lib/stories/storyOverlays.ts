import type { StoryOverlay } from "../api/stories.api";

export const OVERLAY_MIN_SCALE = 0.45;
export const OVERLAY_MAX_SCALE = 3.2;

export type CanvasSize = {
  width: number;
  height: number;
};

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function clampOverlayScale(scale: number): number {
  const safe = Number.isFinite(scale) ? scale : 1;
  return Number(clampNumber(safe, OVERLAY_MIN_SCALE, OVERLAY_MAX_SCALE).toFixed(2));
}

export function normalizeOverlayRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  let deg = degrees % 360;
  if (deg > 180) deg -= 360;
  if (deg < -180) deg += 360;
  return Number(deg.toFixed(1));
}

/**
 * Clamp overlay center coordinates (0..100%) so the element remains comfortably
 * inside the story canvas across different device aspect ratios.
 */
export function clampOverlayPosition(
  xPercent: number,
  yPercent: number,
  canvas?: CanvasSize | null,
  itemSize?: { width?: number; height?: number } | null,
): { x: number; y: number } {
  let minX = 8;
  let minY = 8;
  if (canvas && canvas.width > 40 && itemSize?.width) {
    minX = clampNumber(((itemSize.width * 0.42) / canvas.width) * 100, 8, 28);
  }
  if (canvas && canvas.height > 40 && itemSize?.height) {
    minY = clampNumber(((itemSize.height * 0.42) / canvas.height) * 100, 8, 28);
  }
  return {
    x: Number(clampNumber(xPercent, minX, 100 - minX).toFixed(2)),
    y: Number(clampNumber(yPercent, minY, 100 - minY).toFixed(2)),
  };
}

const INITIAL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [-15, -11],
  [15, -11],
  [-15, 11],
  [15, 11],
  [0, -17],
  [0, 17],
];

export function createOverlayId(prefix = "ov"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createStoryOverlay(params: {
  type: "emoji" | "text";
  content: string;
  existingCount?: number;
  color?: string;
  font?: string;
}): StoryOverlay {
  const idx = (params.existingCount ?? 0) % INITIAL_OFFSETS.length;
  const [dx, dy] = INITIAL_OFFSETS[idx];
  const { x, y } = clampOverlayPosition(50 + dx, 46 + dy);
  return {
    id: createOverlayId(params.type),
    type: params.type,
    content: params.content,
    x,
    y,
    scale: 1,
    color: params.color || "#FFFFFF",
    font: params.font || "sans",
    rotation: 0,
  };
}

export function updateOverlayById(
  overlays: StoryOverlay[],
  id: string,
  patch: Partial<
    Pick<
      StoryOverlay,
      "x" | "y" | "scale" | "rotation" | "color" | "font" | "content"
    >
  >,
  canvas?: CanvasSize | null,
  itemSize?: { width?: number; height?: number } | null,
): StoryOverlay[] {
  return overlays.map((ov) => {
    if (ov.id !== id) return ov;
    const nextPos =
      patch.x !== undefined || patch.y !== undefined
        ? clampOverlayPosition(
            patch.x ?? ov.x,
            patch.y ?? ov.y,
            canvas,
            itemSize,
          )
        : { x: ov.x, y: ov.y };
    return {
      ...ov,
      ...patch,
      x: nextPos.x,
      y: nextPos.y,
      scale:
        patch.scale !== undefined ? clampOverlayScale(patch.scale) : ov.scale,
      rotation:
        patch.rotation !== undefined
          ? normalizeOverlayRotation(patch.rotation)
          : ov.rotation,
    };
  });
}

export function duplicateOverlayById(
  overlays: StoryOverlay[],
  id: string,
): { overlays: StoryOverlay[]; duplicatedId: string | null } {
  const source = overlays.find((o) => o.id === id);
  if (!source) return { overlays, duplicatedId: null };
  const pos = clampOverlayPosition(source.x + 7, source.y + 7);
  const copy: StoryOverlay = {
    ...source,
    id: createOverlayId(source.type),
    x: pos.x,
    y: pos.y,
  };
  return {
    overlays: [...overlays, copy],
    duplicatedId: copy.id,
  };
}

export function removeOverlayById(
  overlays: StoryOverlay[],
  id: string,
): StoryOverlay[] {
  return overlays.filter((o) => o.id !== id);
}

export function sanitizeOverlaysForSubmit(
  overlays: StoryOverlay[],
): StoryOverlay[] {
  return overlays
    .filter((o) => Boolean(o.content && o.content.trim().length > 0))
    .map((o) => {
      const pos = clampOverlayPosition(o.x, o.y);
      return {
        id: o.id || createOverlayId(o.type),
        type: o.type === "emoji" ? "emoji" : "text",
        content: o.content.trim(),
        x: pos.x,
        y: pos.y,
        scale: clampOverlayScale(o.scale),
        color: o.color || "#FFFFFF",
        font: o.font || "sans",
        rotation: normalizeOverlayRotation(o.rotation),
      };
    });
}
