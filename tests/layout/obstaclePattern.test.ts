import { describe, it, expect } from 'vitest';
import { arrayObstacles, extendPattern } from '@/engine/layout/obstaclePattern';
import type { Obstacle } from '@/types';

// 30m × 20m の敷地
const site = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 20 }, { x: 0, y: 20 }];
const col = (id: string, cx: number, cy: number, angle = 0): Obstacle => ({ id, kind: 'column', cx, cy, w: 0.6, h: 0.6, angle });
const key = (o: { cx: number; cy: number }) => `${o.cx.toFixed(3)},${o.cy.toFixed(3)}`;

describe('柱を等間隔で並べる', () => {
  it('横6m×4本・縦7m×2本で、元を含めて8本になる（7本追加）', () => {
    const seed = col('a', 3, 3);
    const r = arrayObstacles(seed, { dx: 6, nx: 4, dy: 7, ny: 2, fill: false }, site, [seed]);
    expect(r.added).toHaveLength(7);
    const keys = new Set(r.added.map(key));
    for (const [x, y] of [[9, 3], [15, 3], [21, 3], [3, 10], [9, 10], [15, 10], [21, 10]]) expect(keys.has(`${x.toFixed(3)},${y.toFixed(3)}`)).toBe(true);
    r.added.forEach((o) => expect([o.kind, o.w, o.h, o.angle]).toEqual(['column', 0.6, 0.6, 0]));
  });

  it('敷地に入るだけ並べる：敷地外には置かない', () => {
    const seed = col('a', 3, 3);
    const r = arrayObstacles(seed, { dx: 6, nx: 1, dy: 0, ny: 1, fill: 'both' }, site, [seed]);
    // x = 9,15,21,27（-3 は敷地外）
    expect(r.added.map((o) => o.cx).sort((a, b) => a - b)).toEqual([9, 15, 21, 27]);
  });

  it('柱の向きに沿って並べる（30°回転した柱）', () => {
    const seed = col('a', 5, 5, 30);
    const r = arrayObstacles(seed, { dx: 4, nx: 3, dy: 0, ny: 1, fill: false }, site, [seed]);
    expect(r.added).toHaveLength(2);
    expect(r.added[0].cx).toBeCloseTo(5 + 4 * Math.cos(Math.PI / 6), 9);
    expect(r.added[0].cy).toBeCloseTo(5 + 4 * Math.sin(Math.PI / 6), 9);
    expect(r.added[0].angle).toBe(30);
  });

  it('既存の障害物と重なる位置には置かない', () => {
    const seed = col('a', 3, 3);
    const building: Obstacle = { id: 'b', kind: 'building', cx: 15, cy: 3, w: 4, h: 4, angle: 0 };
    const r = arrayObstacles(seed, { dx: 6, nx: 4, dy: 0, ny: 1, fill: false }, site, [seed, building]);
    expect(r.added.map((o) => o.cx)).toEqual([9, 21]);
    expect(r.skipped).toBe(1);
  });
});

describe('置いた柱の間隔を読み取って並べる', () => {
  it('2本：同じ間隔で、2本を結ぶ線上に敷地の端まで並べる', () => {
    const a = col('a', 4, 5), b = col('b', 10, 5);
    const r = extendPattern(a, [a, b], site, 'grid');
    expect(r.spacing).toHaveLength(1);
    expect(r.added.map((o) => o.cx).sort((p, q) => p - q)).toEqual([16, 22, 28]);
    expect(r.message).toContain('6.00m の1列');
    expect(r.message).toContain('3本目');
  });

  it('3本（横6m・縦7m）：格子状に敷地全体へ並べる', () => {
    const a = col('a', 3, 3), b = col('b', 9, 3), c = col('c', 3, 10);
    const r = extendPattern(a, [a, b, c], site, 'grid');
    expect(r.spacing).toHaveLength(2);
    const all = new Set([a, b, c, ...r.added].map(key));
    // x = 3,9,15,21,27 × y = 3,10,17 の 15本
    expect(all.size).toBe(15);
    for (const x of [3, 9, 15, 21, 27]) for (const y of [3, 10, 17]) expect(all.has(`${x.toFixed(3)},${y.toFixed(3)}`)).toBe(true);
    expect(r.message).toContain('6.00m × 7.00m');
  });

  it('1列モードでは格子にしない', () => {
    const a = col('a', 3, 3), b = col('b', 9, 3), c = col('c', 3, 10);
    const r = extendPattern(a, [a, b, c], site, 'line');
    expect(r.added.every((o) => Math.abs(o.cy - 3) < 1e-9)).toBe(true);
  });

  it('斜めに置いた柱の並びにも合わせる', () => {
    const f = (20 * Math.PI) / 180;
    const a = col('a', 3, 3, 20), b = col('b', 3 + 5 * Math.cos(f), 3 + 5 * Math.sin(f), 20);
    const r = extendPattern(a, [a, b], site, 'grid');
    r.added.forEach((o) => {
      const t = Math.atan2(o.cy - 3, o.cx - 3);
      expect(Math.abs(t - f) < 1e-9 || Math.abs(t - f + Math.PI) < 1e-9).toBe(true);
      expect(Math.hypot(o.cx - 3, o.cy - 3) % 5).toBeCloseTo(0, 6);
    });
    expect(r.added.length).toBeGreaterThan(2);
  });

  it('大きさや種類が違うものは間隔の手がかりにしない', () => {
    const a = col('a', 3, 3);
    const big: Obstacle = { ...col('b', 9, 3), w: 1.0 };
    const pole: Obstacle = { ...col('c', 3, 9), kind: 'pole' };
    const r = extendPattern(a, [a, big, pole], site, 'grid');
    expect(r.added).toHaveLength(0);
    expect(r.message).toContain('もう1本');
  });

  it('角の柱を基準にしても、間隔は縦横の最短（斜めの距離にしない）', () => {
    const a = col('a', 3, 3), b = col('b', 9, 3), c = col('c', 3, 10);
    const r = extendPattern(c, [a, b, c], site, 'grid');
    expect(r.message).toContain('6.00m × 7.00m');
    const all = new Set([a, b, c, ...r.added].map(key));
    expect(all.size).toBe(15);
  });
});

import { optimizeParkingDetailed } from '@/engine/parking-optimizer/optimizer';
import { checkInterference } from '@/engine/validation/interference';
import { createProject } from '@/services/projectFactory';
import { currentSite } from '@/engine/export/drawingModel';
describe('並べた柱と駐車場の自動配置', () => {
  it('自動配置は柱と重ならない', async () => {
    const d = createProject('c');
    const s = currentSite(d)!;
    const a = col('a', 5, 7.5), b = col('b', 10, 7.5);
    const r0 = extendPattern(a, [a, b], s, 'line');
    const obstacles: Obstacle[] = [a, b, ...r0.added.map((o, i) => ({ ...o, id: `p${i}` }))];
    expect(obstacles.length).toBeGreaterThanOrEqual(3);
    const r = await optimizeParkingDetailed({ site: s, obstacles, entrances: d.entrances, stallType: d.stallTypes[0], settings: d.parking }, { yieldEvery: 1e9 });
    expect(r.plans.length).toBeGreaterThan(0);
    for (const p of r.plans) expect(checkInterference(s, p.stalls, obstacles, [], d.parking).obstacleHits).toEqual([]);
  }, 120000);
});
