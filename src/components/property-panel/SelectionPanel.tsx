'use client';
import type { JSX } from 'react';
import { useState } from 'react';
import type { Aisle, Obstacle, SiteElement, Stall } from '@/types';
import { useProject } from '@/stores/projectStore';
import { Btn, LengthInput, NumInput, Section, Select } from '@/components/ui';
import { RectEditor } from './ObjectsPanel';
import { alignStalls, deleteStalls, distributeStalls, duplicateStalls, moveStalls, newId, rotateStalls } from '@/engine/parking-optimizer/stallOps';
import { currentSite, OBSTACLE_STYLE } from '@/engine/export/drawingModel';
import { vertexName } from '@/engine/geometry/polygon';
import { moveVertexLand } from '@/engine/constraints/vertexEdit';
import { deleteSelection } from '@/components/selectionActions';
import { arrayObstacles, extendPattern, type PatternResult } from '@/engine/layout/obstaclePattern';
import type { ProjectDoc } from '@/types';

export function SelectionPanel(): JSX.Element {
  const doc = useProject((s) => s.doc)!;
  const { selKind, selIds, commit, clearSelection, select, locked, setLand } = useProject();
  const ids = new Set(selIds);
  const unit = doc.display.unit;
  const [dx, setDx] = useState<number | null>(0);
  const [dy, setDy] = useState<number | null>(0);
  const [gap, setGap] = useState<number | null>(0);

  const del = (): void => deleteSelection();

  if (!selKind || !selIds.length) {
    return (
      <Section title="選択">
        <p className="text-[13px] text-neutral-600" data-testid="no-selection">
          図面上の駐車枠・障害物・通路をタップすると、寸法・角度・座標を数値で編集できます。「複数選択」をオンにすると複数の枠をまとめて操作できます。
        </p>
        <Btn className="mt-2" disabled={!doc.stalls.length} onClick={() => select('stall', doc.stalls.map((s) => s.id))} testId="select-all-stalls">
          全駐車枠を選択
        </Btn>
      </Section>
    );
  }

  if (selKind === 'stall') {
    const sel = doc.stalls.filter((s) => ids.has(s.id));
    const one = sel.length === 1 ? sel[0] : null;
    const upd = (patch: Partial<Stall>): void => commit('駐車枠の編集', (d) => ({ ...d, stalls: d.stalls.map((s) => (ids.has(s.id) ? { ...s, ...patch } : s)) }));
    return (
      <Section title={`駐車枠 ${sel.length}台を選択中`}>
        {one && (
          <div className="space-y-2" data-testid="stall-editor">
            <Select label="種類" value={one.typeId} options={doc.stallTypes.map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => {
              const t = doc.stallTypes.find((x) => x.id === v)!;
              upd({ typeId: v, width: t.width, depth: t.depth });
            }} />
            <RectEditor unit={unit} shape={{ cx: one.cx, cy: one.cy, w: one.width, h: one.depth, angle: one.angle }} onChange={(p) => upd({ ...(p.cx !== undefined && { cx: p.cx }), ...(p.cy !== undefined && { cy: p.cy }), ...(p.w !== undefined && { width: p.w }), ...(p.h !== undefined && { depth: p.h }), ...(p.angle !== undefined && { angle: p.angle }) })} />
          </div>
        )}
        <div className="mt-3 grid grid-cols-4 gap-1">
          <Btn disabled={locked} onClick={() => commit('回転', (d) => ({ ...d, stalls: rotateStalls(d.stalls, ids, 15) }))} title="15°回転" testId="rotate-15">
            ⟲15°
          </Btn>
          <Btn disabled={locked} onClick={() => commit('回転', (d) => ({ ...d, stalls: rotateStalls(d.stalls, ids, -15) }))} title="−15°回転">
            ⟳15°
          </Btn>
          <Btn disabled={locked} onClick={() => commit('回転', (d) => ({ ...d, stalls: rotateStalls(d.stalls, ids, 90) }))} title="90°回転" testId="rotate-90">
            90°
          </Btn>
          <Btn disabled={locked} onClick={() => commit('回転', (d) => ({ ...d, stalls: rotateStalls(d.stalls, ids, 1) }))} title="1°回転">
            ⟲1°
          </Btn>
          <Btn
            disabled={locked}
            testId="duplicate"
            onClick={() => {
              let nid: string[] = [];
              commit('複製', (d) => {
                const r = duplicateStalls(d.stalls, ids);
                nid = r.newIds;
                return { ...d, stalls: r.stalls };
              });
              select('stall', nid);
            }}
          >
            複製
          </Btn>
          <Btn disabled={locked || sel.length < 2} onClick={() => commit('整列', (d) => ({ ...d, stalls: alignStalls(d.stalls, ids, 'row') }))}>
            整列
          </Btn>
          <Btn disabled={locked || sel.length < 3} onClick={() => commit('等間隔配置', (d) => ({ ...d, stalls: distributeStalls(d.stalls, ids) }))}>
            等間隔
          </Btn>
          <Btn variant="danger" disabled={locked} onClick={del} testId="delete-selection">
            削除
          </Btn>
        </div>
        <div className="mt-3 grid grid-cols-[1fr_1fr_auto] items-end gap-1">
          <NumInput label="ΔX" value={dx} digits={3} onChange={setDx} />
          <NumInput label="ΔY" value={dy} digits={3} onChange={setDy} />
          <Btn disabled={locked} onClick={() => commit('一括移動', (d) => ({ ...d, stalls: moveStalls(d.stalls, ids, dx ?? 0, dy ?? 0) }))} testId="move-by">
            移動
          </Btn>
        </div>
        {sel.length >= 2 && (
          <div className="mt-2 grid grid-cols-[1fr_auto] items-end gap-1">
            <LengthInput label="枠間隔" unit={unit} value={gap} onChange={setGap} />
            <Btn disabled={locked} onClick={() => commit('枠間隔で詰める', (d) => ({ ...d, stalls: distributeStalls(d.stalls, ids, gap ?? 0) }))}>
              間隔で並べる
            </Btn>
          </div>
        )}
      </Section>
    );
  }

  if (selKind === 'vertex') {
    const site = currentSite(doc);
    const i = Number(selIds[0]);
    if (!site || !site[i]) return <Section title="頂点">—</Section>;
    return (
      <Section title={`頂点 ${vertexName(i)}`}>
        <div className="grid grid-cols-2 gap-2">
          <NumInput label="X" value={site[i].x} digits={4} onChange={(v) => v !== null && setLand(moveVertexLand(doc.land, site, i, { x: v, y: site[i].y }), '頂点の移動')} />
          <NumInput label="Y" value={site[i].y} digits={4} onChange={(v) => v !== null && setLand(moveVertexLand(doc.land, site, i, { x: site[i].x, y: v }), '頂点の移動')} />
        </div>
        <Btn variant="danger" className="mt-2" disabled={site.length <= 3 || locked} onClick={del}>
          この頂点を削除
        </Btn>
        <p className="mt-2 text-[12px] text-neutral-500">頂点を直接編集すると、座標を基準に辺・対角線・角度の入力値が更新されます。</p>
      </Section>
    );
  }

  // 障害物・設備・通路
  type R = Obstacle | SiteElement | Aisle;
  const list: R[] = selKind === 'obstacle' ? doc.obstacles : selKind === 'element' ? doc.elements : doc.aisles;
  const one = list.find((o) => o.id === selIds[0]);
  if (!one) return <Section title="選択">—</Section>;
  const key = selKind === 'obstacle' ? 'obstacles' : selKind === 'element' ? 'elements' : 'aisles';
  const upd = (patch: Partial<R>): void => commit('数値編集', (d) => ({ ...d, [key]: (d[key] as R[]).map((o) => (o.id === one.id ? { ...o, ...patch } : o)) }));
  return (
    <Section title={selKind === 'obstacle' ? `障害物：${OBSTACLE_STYLE[(one as Obstacle).kind]?.name}` : selKind === 'aisle' ? '通路' : '設備'}>
      {selKind === 'obstacle' && (
        <div className="mb-2 space-y-2">
          <Select label="種類" value={(one as Obstacle).kind} options={Object.entries(OBSTACLE_STYLE).map(([k, v]) => ({ value: k, label: v.name }))} onChange={(v) => upd({ kind: v } as Partial<R>)} />
          <input className="h-10 w-full rounded border border-neutral-300 px-2 text-[16px]" placeholder="ラベル（任意）" value={(one as Obstacle).label ?? ''} onChange={(e) => commit('ラベルの変更', (d) => ({ ...d, [key]: (d[key] as R[]).map((o) => (o.id === one.id ? { ...o, label: e.target.value.slice(0, 30) } : o)) }), { coalesce: true })} />
        </div>
      )}
      {selKind === 'aisle' && (
        <div className="mb-2 grid grid-cols-[1fr_auto] gap-2">
          <Select label="種類" value={(one as Aisle).kind} options={[{ value: 'oneway', label: '一方通行' }, { value: 'twoway', label: '双方向' }, { value: 'pedestrian', label: '歩行者通路' }]} onChange={(v) => upd({ kind: v } as Partial<R>)} />
          <Btn onClick={() => upd({ direction: ((one as Aisle).direction * -1) as 1 | -1 } as Partial<R>)}>向き反転</Btn>
        </div>
      )}
      <RectEditor unit={unit} shape={one} onChange={(p) => upd(p as Partial<R>)} wLabel={selKind === 'aisle' ? '長さ' : '幅'} hLabel={selKind === 'aisle' ? '通路幅' : '奥行'} />
      <div className="mt-2 grid grid-cols-3 gap-1">
        <Btn disabled={locked} onClick={() => upd({ angle: one.angle + 90 })}>90°回転</Btn>
        <Btn
          disabled={locked}
          onClick={() => {
            const id = newId('c');
            commit('複製', (d) => ({ ...d, [key]: [...(d[key] as R[]), { ...one, id, cx: one.cx + 1, cy: one.cy - 1 }] }));
            select(selKind, [id]);
          }}
        >
          複製
        </Btn>
        <Btn variant="danger" disabled={locked} onClick={del}>
          削除
        </Btn>
      </div>
      {selKind === 'obstacle' && <PatternTools doc={doc} seed={one as Obstacle} />}
    </Section>
  );
}

/** 同じ間隔で並べる（間隔・本数を指定／置いた柱の間隔を読み取って敷地全体に） */
function PatternTools({ doc, seed }: { doc: ProjectDoc; seed: Obstacle }): JSX.Element {
  const { commit, select, locked } = useProject();
  const unit = doc.display.unit;
  const [dx, setDx] = useState<number | null>(6);
  const [nx, setNx] = useState<number | null>(3);
  const [dy, setDy] = useState<number | null>(0);
  const [ny, setNy] = useState<number | null>(1);
  const [fill, setFill] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const site = currentSite(doc);
  const apply = (r: PatternResult, label: string): void => {
    if (!r.added.length) {
      setMsg(r.message);
      return;
    }
    const ids = r.added.map(() => newId('o'));
    commit(label, (d) => ({ ...d, obstacles: [...d.obstacles, ...r.added.map((o, i) => ({ ...o, id: ids[i] }))] }));
    setMsg(`${r.message.replace('追加します', '追加しました')}${r.skipped ? `（敷地外・重なり ${r.skipped}か所は除外）` : ''}。元に戻す（↶）で取り消せます。`);
    select('obstacle', [seed.id]);
  };
  const preview = arrayObstacles(seed, { dx: dx ?? 0, nx: nx ?? 1, dy: dy ?? 0, ny: ny ?? 1, fill: fill ? 'both' : false }, site, doc.obstacles);
  const mates = doc.obstacles.filter((o) => o.id !== seed.id && o.kind === seed.kind && Math.abs(o.w - seed.w) < 0.011 && Math.abs(o.h - seed.h) < 0.011).length;
  return (
    <div className="mt-4 border-t border-neutral-200 pt-3" data-testid="pattern-tools">
      <div className="text-[13px] font-bold">同じ間隔で並べる</div>
      <div className="mt-2 rounded-md border border-neutral-200 p-2">
        <div className="text-[12px] font-bold">置いた柱の間隔を読み取って並べる</div>
        <p className="mt-0.5 text-[12px] text-neutral-600">
          同じ大きさの柱を間隔をあけて2本置くと、その間隔で敷地の端まで並べます。縦方向にも置いた3本（L字）なら格子状に敷地全体へ並べます。
          {mates === 0 ? ' 今は同じ大きさの柱がこの1本だけです。' : ` 同じ大きさの柱：ほかに${mates}本。`}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn variant="primary" disabled={locked} testId="pattern-grid" onClick={() => apply(extendPattern(seed, doc.obstacles, site, 'grid'), '柱を同じ間隔で並べる')}>
            敷地全体に並べる
          </Btn>
          <Btn disabled={locked} testId="pattern-line" onClick={() => apply(extendPattern(seed, doc.obstacles, site, 'line'), '柱を同じ間隔で1列に並べる')}>
            1列だけ並べる
          </Btn>
        </div>
      </div>
      <div className="mt-2 rounded-md border border-neutral-200 p-2">
        <div className="text-[12px] font-bold">間隔と本数を指定して並べる</div>
        <p className="mt-0.5 text-[12px] text-neutral-600">選んだ柱を起点に、柱の向きに沿って並べます（間隔は柱の中心から中心まで）。</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <LengthInput label="横間隔" unit={unit} value={dx} min={0} onChange={setDx} testId="pattern-dx" />
          <div className={fill ? 'pointer-events-none opacity-40' : undefined}>
            <NumInput label="横本数" value={nx} digits={0} onChange={(v) => setNx(v === null ? null : Math.max(1, Math.min(200, Math.round(v))))} testId="pattern-nx" keypadMode="integer" />
          </div>
          <LengthInput label="縦間隔" unit={unit} value={dy} min={0} onChange={setDy} testId="pattern-dy" />
          <div className={fill ? 'pointer-events-none opacity-40' : undefined}>
            <NumInput label="縦本数" value={ny} digits={0} onChange={(v) => setNy(v === null ? null : Math.max(1, Math.min(200, Math.round(v))))} testId="pattern-ny" keypadMode="integer" />
          </div>
        </div>
        <label className="mt-2 flex min-h-[40px] items-center gap-2 text-[13px]">
          <input type="checkbox" className="h-5 w-5" checked={fill} onChange={(e) => setFill(e.target.checked)} data-testid="pattern-fill" />
          本数を決めず、敷地に入るだけ並べる（前後・左右の両方向）
        </label>
        <Btn className="mt-1 w-full" disabled={locked || !preview.added.length} testId="pattern-array" onClick={() => apply(preview, '柱を等間隔で並べる')}>
          {preview.added.length ? `並べる（${preview.added.length}本追加）` : '並べる'}
        </Btn>
      </div>
      {msg && (
        <p className="mt-2 rounded-md bg-teal-light/50 px-2 py-1.5 text-[12px] text-ink" data-testid="pattern-msg" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
