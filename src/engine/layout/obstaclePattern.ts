// 柱などを同じ間隔で並べる（等間隔コピー／置いた柱の間隔を読み取って敷地全体に並べる）
import type { Obstacle, Vec2 } from '@/types';
import { convexPolygonsOverlap, pointInPolygon, rectCorners } from '@/engine/geometry/polygon';

export interface ArrayOptions {
  /** 横方向（障害物の幅方向）の中心間隔 m。0 なら横には並べない */
  dx: number;
  /** 横方向の本数（元を含む） */
  nx: number;
  /** 縦方向（奥行方向）の中心間隔 m */
  dy: number;
  ny: number;
  /** 本数を無視し、敷地に入るだけ並べる（元の位置から正の向きへ。両方向は both） */
  fill: false | 'forward' | 'both';
}

export interface PatternResult {
  /** 追加する障害物（id は呼び出し側で付ける） */
  added: Omit<Obstacle, 'id'>[];
  /** 読み取った間隔（実寸ベクトル） */
  spacing: Vec2[];
  /** 既存と重なる・敷地外のため置かなかった数 */
  skipped: number;
  message: string;
}

const MAX_ADD = 600;

/** 置こうとする位置が既存の障害物と重なる、または敷地外なら置かない */
function placeable(c: Vec2, seed: Obstacle, site: Vec2[] | null, existing: Obstacle[]): boolean {
  if (site && site.length >= 3 && !pointInPolygon(c, site, 1e-6)) return false;
  const r = rectCorners({ ...seed, cx: c.x, cy: c.y });
  for (const o of existing) {
    if (Math.hypot(o.cx - c.x, o.cy - c.y) < 0.02) return false;
    if (convexPolygonsOverlap(r, rectCorners(o), 1e-3)) return false;
  }
  return true;
}

function collect(seed: Obstacle, centers: Vec2[], site: Vec2[] | null, existing: Obstacle[]): { added: Omit<Obstacle, 'id'>[]; skipped: number } {
  const added: Omit<Obstacle, 'id'>[] = [];
  let skipped = 0;
  const placed: Obstacle[] = [...existing];
  for (const c of centers) {
    if (added.length >= MAX_ADD) break;
    if (!placeable(c, seed, site, placed)) {
      skipped++;
      continue;
    }
    const o = { kind: seed.kind, cx: c.x, cy: c.y, w: seed.w, h: seed.h, angle: seed.angle, ...(seed.label ? { label: seed.label } : {}) };
    added.push(o);
    placed.push({ ...o, id: '_' });
  }
  return { added, skipped };
}

/** 選んだ障害物を基準に、指定の間隔・本数で縦横に並べる（向きは基準の障害物に合わせる） */
export function arrayObstacles(seed: Obstacle, opt: ArrayOptions, site: Vec2[] | null, existing: Obstacle[]): PatternResult {
  const t = (seed.angle * Math.PI) / 180;
  const ux = { x: Math.cos(t), y: Math.sin(t) }; // 幅方向
  const uy = { x: -Math.sin(t), y: Math.cos(t) }; // 奥行方向
  const range = (d: number, n: number): number[] => {
    if (!(d > 0)) return [0];
    if (opt.fill) {
      const span = site && site.length >= 3 ? Math.max(...site.map((p) => Math.hypot(p.x - seed.cx, p.y - seed.cy))) : d * 50;
      const k = Math.min(200, Math.ceil(span / d) + 1);
      const out: number[] = [];
      for (let i = opt.fill === 'both' ? -k : 0; i <= k; i++) out.push(i);
      return out;
    }
    return Array.from({ length: Math.max(1, Math.min(200, Math.round(n))) }, (_, i) => i);
  };
  const centers: Vec2[] = [];
  for (const j of range(opt.dy, opt.ny))
    for (const i of range(opt.dx, opt.nx)) {
      if (i === 0 && j === 0) continue;
      centers.push({ x: seed.cx + ux.x * i * opt.dx + uy.x * j * opt.dy, y: seed.cy + ux.y * i * opt.dx + uy.y * j * opt.dy });
    }
  const others = existing.filter((o) => o.id !== seed.id);
  const r = collect(seed, centers, site, [seed, ...others]);
  const spacing = [opt.dx > 0 ? { x: ux.x * opt.dx, y: ux.y * opt.dx } : null, opt.dy > 0 ? { x: uy.x * opt.dy, y: uy.y * opt.dy } : null].filter(Boolean) as Vec2[];
  return { ...r, spacing, message: r.added.length ? `${r.added.length}本を追加します` : '追加できる位置がありません（敷地外か、既存の障害物と重なります）' };
}

/** 同じ種類・同じ大きさ・同じ向きの障害物か */
function sameShape(a: Obstacle, b: Obstacle): boolean {
  const da = ((((a.angle - b.angle) % 180) + 180) % 180);
  return a.kind === b.kind && Math.abs(a.w - b.w) < 0.011 && Math.abs(a.h - b.h) < 0.011 && (da < 0.6 || da > 179.4);
}

/**
 * 置いた柱の間隔を読み取り、同じ間隔で敷地全体に並べる。
 * 基準の柱から最も近い同じ大きさの柱までを1つ目の間隔、それと向きの違う最も近い柱までを2つ目の間隔とする。
 * mode='line' なら1つ目の間隔の方向（2本を結ぶ線上）だけに並べる。
 */
export function extendPattern(seed: Obstacle, existing: Obstacle[], site: Vec2[] | null, mode: 'grid' | 'line'): PatternResult {
  const mates = existing.filter((o) => o.id !== seed.id && sameShape(o, seed));
  if (!mates.length) return { added: [], spacing: [], skipped: 0, message: '同じ大きさの柱がもう1本必要です。間隔をあけて2本目を置いてから押してください' };
  const vecs = mates.map((o) => ({ x: o.cx - seed.cx, y: o.cy - seed.cy })).filter((v) => Math.hypot(v.x, v.y) > 0.05).sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
  if (!vecs.length) return { added: [], spacing: [], skipped: 0, message: '柱どうしが重なっています' };
  let a = vecs[0];
  let la = Math.hypot(a.x, a.y);
  let b: Vec2 | null = null;
  if (mode === 'grid')
    for (const v of vecs.slice(1)) {
      const lv = Math.hypot(v.x, v.y);
      if (Math.abs((a.x * v.y - a.y * v.x) / (la * lv)) > Math.sin((20 * Math.PI) / 180)) {
        b = v;
        break;
      }
    }
  if (b) {
    // 斜め方向の柱を拾った場合も、いちばん短い縦横の間隔に直す（同じ並びのまま）
    [a, b] = reduceBasis(a, b);
    la = Math.hypot(a.x, a.y);
  }
  const span = site && site.length >= 3 ? Math.max(...site.map((p) => Math.hypot(p.x - seed.cx, p.y - seed.cy))) : la * 30;
  const ka = Math.min(200, Math.ceil(span / la) + 1);
  const kb = b ? Math.min(200, Math.ceil(span / Math.hypot(b.x, b.y)) + 1) : 0;
  const centers: Vec2[] = [];
  for (let j = -kb; j <= kb; j++)
    for (let i = -ka; i <= ka; i++) {
      if (i === 0 && j === 0) continue;
      centers.push({ x: seed.cx + i * a.x + (b ? j * b.x : 0), y: seed.cy + i * a.y + (b ? j * b.y : 0) });
    }
  // 基準に近い順に置く（上限に達したとき近くから埋まるように）
  centers.sort((p, q) => Math.hypot(p.x - seed.cx, p.y - seed.cy) - Math.hypot(q.x - seed.cx, q.y - seed.cy));
  const r = collect(seed, centers, site, existing);
  const spacing = b ? [a, b] : [a];
  const fmt = (v: Vec2): string => `${Math.hypot(v.x, v.y).toFixed(2)}m`;
  const what = b ? `間隔 ${fmt(a)} × ${fmt(b)} の格子状` : `間隔 ${fmt(a)} の1列`;
  const hint = mode === 'grid' && !b ? '（縦方向にも並べるには、向きの違う位置に3本目を置いてください）' : '';
  return { ...r, spacing, message: r.added.length ? `${what}で${r.added.length}本を追加します${hint}` : `${what}で追加できる位置がありません${hint}` };
}

/** 2次元の格子の基底を最短の組に直す（ガウスの簡約）。並ぶ位置は変わらない */
export function reduceBasis(a: Vec2, b: Vec2): [Vec2, Vec2] {
  let u = a, v = b;
  for (let it = 0; it < 50; it++) {
    if (Math.hypot(u.x, u.y) > Math.hypot(v.x, v.y)) [u, v] = [v, u];
    const k = Math.round((u.x * v.x + u.y * v.y) / (u.x * u.x + u.y * u.y));
    if (k === 0) break;
    v = { x: v.x - k * u.x, y: v.y - k * u.y };
  }
  return [u, v];
}
