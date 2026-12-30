// 障害物を置くときの大きさ（種類ごと）。端末に記憶する（次回も同じ大きさで置ける）
import { create } from 'zustand';

export const OBSTACLE_DEFAULT: Record<string, { w: number; h: number }> = {
  building: { w: 8, h: 6 },
  column: { w: 0.6, h: 0.6 },
  pole: { w: 0.4, h: 0.4 },
  tree: { w: 2, h: 2 },
  sign: { w: 2, h: 0.4 },
  fence: { w: 10, h: 0.15 },
  retainingWall: { w: 10, h: 0.3 },
  waterway: { w: 10, h: 1 },
  gutter: { w: 10, h: 0.3 },
  planting: { w: 4, h: 1 },
  structure: { w: 3, h: 3 },
  setback: { w: 10, h: 2 },
  noParking: { w: 5, h: 5 },
};

const KEY = 'ldc-obstacle-sizes';
function load(): Record<string, { w: number; h: number }> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, { w: unknown; h: unknown }>;
    const out: Record<string, { w: number; h: number }> = {};
    for (const [k, v] of Object.entries(raw)) {
      const w = Number(v?.w), h = Number(v?.h);
      if (k in OBSTACLE_DEFAULT && w >= 0.05 && w <= 500 && h >= 0.05 && h <= 500) out[k] = { w, h };
    }
    return out;
  } catch {
    return {};
  }
}

interface ObjectsUi {
  sizes: Record<string, { w: number; h: number }>;
  sizeOf(kind: string): { w: number; h: number };
  setSize(kind: string, s: Partial<{ w: number; h: number }>): void;
}

export const useObjectsUi = create<ObjectsUi>((set, get) => ({
  sizes: typeof window === 'undefined' ? {} : load(),
  sizeOf: (kind) => get().sizes[kind] ?? OBSTACLE_DEFAULT[kind] ?? { w: 3, h: 3 },
  setSize: (kind, s) => {
    const next = { ...get().sizes, [kind]: { ...get().sizeOf(kind), ...s } };
    set({ sizes: next });
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* 保存できない環境では今回だけ有効 */
    }
  },
}));
