// 測量図（PDF・PNG・JPEG）取込 → 縮尺合わせ → 回転補正 → 頂点配置 → 寸法確認 → 作図 の E2E
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';

const FIX = path.resolve('tests/e2e/fixtures');
const IMG = { w: 2000, h: 1500 };
// survey.png の敷地の角（画像ピクセル）：20m × 15m（80px/m）
const RECT = [{ u: 200, v: 1300 }, { u: 1800, v: 1300 }, { u: 1800, v: 100 }, { u: 200, v: 100 }];

const isMobile = (info: TestInfo): boolean => info.project.name !== 'desktop';

async function tapAt(page: Page, info: TestInfo, x: number, y: number): Promise<void> {
  if (isMobile(info)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function press(page: Page, info: TestInfo, testId: string): Promise<void> {
  const el = page.getByTestId(testId);
  if (isMobile(info)) await el.tap();
  else await el.click();
}

async function openUnderlayTab(page: Page, info: TestInfo): Promise<void> {
  await press(page, info, isMobile(info) ? 'mtab-underlay' : 'tab-underlay');
  await expect(page.getByTestId('underlay-panel')).toBeVisible();
}

/** パネル開閉・全体表示のアニメーションが終わり、下絵の表示位置が安定するまで待つ */
async function settle(page: Page): Promise<void> {
  let prev = '';
  for (let i = 0; i < 40; i++) {
    const b = await page.getByTestId('underlay-image').boundingBox();
    const key = b ? `${b.x.toFixed(1)},${b.y.toFixed(1)},${b.width.toFixed(1)}` : '';
    if (key && key === prev) return;
    prev = key;
    await page.waitForTimeout(120);
  }
}

/** 下絵の画像座標 → 画面座標（回転なしの場合：表示矩形から線形変換） */
async function screenOf(page: Page, p: { u: number; v: number }): Promise<{ x: number; y: number }> {
  const b = (await page.getByTestId('underlay-image').boundingBox())!;
  return { x: b.x + (p.u / IMG.w) * b.width, y: b.y + (p.v / IMG.h) * b.height };
}

async function importFile(page: Page, info: TestInfo, file: string): Promise<void> {
  await page.goto('./');
  await press(page, info, 'home-new');
  await openUnderlayTab(page, info);
  await page.getByTestId('underlay-file').setInputFiles(path.join(FIX, file));
  await expect(page.getByTestId('underlay-image')).toBeVisible({ timeout: 30_000 });
}

/** パネルを開く（モバイルでツール選択時に閉じるため） */
async function ensurePanel(page: Page, info: TestInfo): Promise<void> {
  if (!(await page.getByTestId('underlay-panel').isVisible())) await openUnderlayTab(page, info);
}

async function keypadType(page: Page, info: TestInfo, text: string): Promise<void> {
  await expect(page.getByTestId('keypad')).toBeVisible();
  for (const ch of text) await press(page, info, ch === '.' ? 'kp-dot' : `kp-${ch}`);
  await press(page, info, 'kp-ok');
  await expect(page.getByTestId('keypad')).toHaveCount(0);
}

test('PNG：基準寸法で縮尺合わせ→頂点配置→寸法を確認・修正→敷地図面を作成→再読込', async ({ page }, info) => {
  await importFile(page, info, 'survey.png');
  await expect(page.getByTestId('underlay-scale')).toHaveAttribute('data-method', 'none');

  // 透明度
  await page.getByTestId('underlay-opacity').fill('30');
  await expect(page.getByTestId('underlay-image')).toHaveAttribute('data-opacity', '0.3');
  await expect(page.getByTestId('underlay-opacity-value')).toHaveText('30%');

  // 基準寸法：A–B（20.00m）を2点指定して実寸を入力
  await press(page, info, 'ul-calibrate');
  await expect(page.getByTestId('underlay-banner')).toBeVisible();
  await press(page, info, 'zoom-fit');
  await settle(page);
  for (const p of [RECT[0], RECT[1]]) {
    const s = await screenOf(page, p);
    await tapAt(page, info, s.x, s.y);
  }
  await keypadType(page, info, '20');
  await ensurePanel(page, info);
  await expect(page.getByTestId('underlay-scale')).toHaveAttribute('data-method', 'reference');
  await expect(page.getByTestId('underlay-scale')).toContainText(/1px = 12\.[3-7]\dmm/);
  await expect(page.getByTestId('cal-label')).toHaveText('基準 20.000m');

  // 頂点配置
  await press(page, info, 'ul-trace');
  await press(page, info, 'zoom-fit');
  await settle(page);
  for (const p of RECT) {
    const s = await screenOf(page, p);
    await tapAt(page, info, s.x, s.y);
  }
  await expect(page.getByTestId('trace-dist-0')).toHaveText(/^(19\.9\d|20\.0\d|20\.1\d)m$/);
  await press(page, info, 'underlay-tool-done');
  await ensurePanel(page, info);
  await expect(page.getByTestId('trace-table')).toContainText('AC');

  // 寸法確認ダイアログ：読取値は未確定、修正・確認するまで作図できない
  await press(page, info, 'ul-confirm-open');
  await expect(page.getByTestId('trace-confirm')).toBeVisible();
  for (const [label, expected] of [['AB', 20], ['BC', 15], ['CD', 20], ['DA', 15], ['AC', 25]] as const) {
    await expect.poll(async () => Math.abs(Number((await page.getByTestId(`tc-value-${label}`).inputValue()) || 'NaN') - expected), { message: label }).toBeLessThan(0.2);
    await expect(page.getByTestId(`tc-state-${label}`)).toHaveText('読取値（要確認）');
  }
  await expect(page.getByTestId('tc-create')).toBeDisabled();
  // 値を修正すると「修正済み」になり、プレビューが再計算される（ここでは一旦 20.5m にしてから記載寸法へ）
  const setVal = async (label: string, val: string): Promise<void> => {
    const el = page.getByTestId(`tc-value-${label}`);
    if (isMobile(info)) {
      await el.tap();
      await press(page, info, 'kp-clear');
      await keypadType(page, info, val);
    } else {
      await el.fill(val);
      await el.press('Enter');
    }
  };
  await setVal('AB', '20.5');
  await expect(page.getByTestId('tc-state-AB')).toHaveText('修正済み');
  await expect(page.getByTestId('tc-preview')).not.toContainText('300.00㎡');
  // 測量図の記載寸法へ修正
  for (const [label, val] of [['AB', '20'], ['BC', '15'], ['CD', '20'], ['DA', '15'], ['AC', '25']] as const) await setVal(label, val);
  await expect(page.getByTestId('tc-preview')).toContainText('300.00㎡');
  await page.getByTestId('tc-checked').check();
  await press(page, info, 'tc-create');
  await expect(page.getByTestId('trace-confirm')).toHaveCount(0);

  // 作図結果：厳密解・300㎡、下絵は位置合わせ済み
  await ensurePanel(page, info);
  await expect(page.getByTestId('fit-error')).toContainText('最大');
  await press(page, info, isMobile(info) ? 'mtab-land' : 'tab-land');
  await expect(page.getByTestId('solve-status')).toHaveAttribute('data-status', 'exact');
  await expect(page.getByTestId('area')).toHaveText('300.00㎡');

  // 元画像と図面データが別々に保存されている
  await page.waitForTimeout(2200); // 自動保存（1.5秒後）を待つ
  const sep = await page.evaluate(async () => {
    const docKey = Object.keys(localStorage).find((k) => k.startsWith('ldc:p:'))!;
    const docJson = localStorage.getItem(docKey)!;
    const doc = JSON.parse(docJson) as { underlay: { originalAssetId: string } };
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('ldc-assets', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const rec = await new Promise<{ size: number; mime: string } | undefined>((res) => {
      const g = db.transaction('assets').objectStore('assets').get(doc.underlay.originalAssetId);
      g.onsuccess = () => res(g.result);
    });
    return { docBytes: docJson.length, hasBase64Image: /iVBORw0KGgo|data:image/.test(docJson), assetSize: rec?.size, assetMime: rec?.mime };
  });
  expect(sep.hasBase64Image).toBe(false);
  expect(sep.docBytes).toBeLessThan(30_000);
  expect(sep.assetMime).toBe('image/png');
  expect(sep.assetSize).toBe(34707);

  // 再読込しても下絵と図面が復元される
  await page.reload();
  // 編集中だった図面がそのまま再表示される（一覧に戻った場合は図面を開く）
  await page.locator('[data-testid="project-item"], [data-testid="editor-mobile"], [data-testid="tab-underlay"]').first().waitFor();
  if (await page.getByTestId('project-item').count()) await press(page, info, 'project-item');
  await expect(page.getByTestId('underlay-image')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('underlay-image')).toHaveAttribute('data-opacity', '0.3');
});

test('JPEG（傾いたスキャン）：2点で水平に回転補正', async ({ page }, info) => {
  await importFile(page, info, 'survey-rotated.jpg');
  await press(page, info, 'ul-rotate-h');
  await press(page, info, 'zoom-fit');
  // 画像上で A(155.1,1228.2)→B(1749.0,1367.6)：5°傾いている
  for (const p of [{ u: 155.1, v: 1228.2 }, { u: 1749.0, v: 1367.6 }]) {
    const s = await screenOf(page, p);
    await tapAt(page, info, s.x, s.y);
  }
  await ensurePanel(page, info);
  await expect.poll(async () => Math.abs(Number(await page.getByTestId('ul-rotation').inputValue()) - 5)).toBeLessThan(0.4);
  const r = Number(await page.getByTestId('ul-rotation').inputValue());
  // 微調整ボタン
  await press(page, info, 'ul-rot-0.1');
  await expect.poll(async () => Number(await page.getByTestId('ul-rotation').inputValue())).toBeCloseTo(r + 0.1, 2);
});

test('PDF：ページを描画し、図面縮尺（1/100）で縮尺合わせ→頂点間距離を測定', async ({ page }, info) => {
  await importFile(page, info, 'survey.pdf');
  await expect(page.getByTestId('underlay-name')).toHaveText('survey.pdf');
  // PDF の図面縮尺（既定 1/250 をまず適用）
  await press(page, info, 'ul-pdf-scale');
  await expect(page.getByTestId('underlay-scale')).toHaveAttribute('data-method', 'pdf-scale');
  // 1/250 が既定 → 1/100 に変更して再適用
  await expect(page.getByTestId('underlay-scale')).toContainText('画像幅 62.50m'); // 250mm × 250
  const denomInput = page.getByLabel('縮尺 1/').first();
  if (isMobile(info)) {
    await denomInput.tap();
    await press(page, info, 'kp-clear');
    await keypadType(page, info, '100');
  } else {
    await denomInput.fill('100');
    await denomInput.press('Enter');
  }
  await press(page, info, 'ul-pdf-scale');
  await expect(page.getByTestId('underlay-scale')).toContainText('画像幅 25.00m');
  // 距離測定：A–B は 20m
  await press(page, info, 'ul-measure');
  await press(page, info, 'zoom-fit');
  await settle(page);
  for (const p of [RECT[0], RECT[1]]) {
    const s = await screenOf(page, p);
    await tapAt(page, info, s.x, s.y);
  }
  const t = await page.getByTestId('measure-label').textContent();
  expect(Math.abs(Number(t!.replace('m', '')) - 20)).toBeLessThan(0.2);
});

test('画像以外のファイルは中身で判定して拒否', async ({ page }, info) => {
  await page.goto('./');
  await press(page, info, 'home-new');
  await openUnderlayTab(page, info);
  await page.getByTestId('underlay-file').setInputFiles(path.join(FIX, 'not-an-image.png'));
  await expect(page.getByTestId('underlay-error')).toContainText('PDF・PNG・JPEG');
  await expect(page.getByTestId('underlay-image')).toHaveCount(0);
});

// 変形地の写真（80px/m）：A(0,0) B(20,0) C(17.5,13) D(1.5,15.5)
const IRR = [{ u: 200, v: 1350 }, { u: 1800, v: 1350 }, { u: 1600, v: 310 }, { u: 320, v: 110 }];
const IRR_SIDES = ['20', '13.2382', '16.1941', '15.5724'];
const IRR_ANGLES = [84.4725, 79.1145, 109.7662, 86.6469];

async function drag(page: Page, info: TestInfo, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const steps = 12;
  if (!isMobile(info)) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let k = 1; k <= steps; k++) await page.mouse.move(from.x + ((to.x - from.x) * k) / steps, from.y + ((to.y - from.y) * k) / steps);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, p?: { x: number; y: number }): Promise<unknown> => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 0, radiusX: 4, radiusY: 4, force: 1 }] : [] } as never);
  await send('touchStart', from);
  for (let k = 1; k <= steps; k++) await send('touchMove', { x: from.x + ((to.x - from.x) * k) / steps, y: from.y + ((to.y - from.y) * k) / steps });
  await send('touchEnd');
  await cdp.detach();
}
async function centerOf(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const b = (await page.getByTestId(testId).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('今の図面を下絵に重ね、移動・頂点ドラッグで形を合わせる（辺の長さは入力値のまま）', async ({ page }, info) => {
  await importFile(page, info, 'survey-irregular.png');
  // 縮尺：A–B = 20m
  await press(page, info, 'ul-calibrate');
  await press(page, info, 'zoom-fit');
  await settle(page);
  for (const p of [IRR[0], IRR[1]]) {
    const s = await screenOf(page, p);
    await tapAt(page, info, s.x, s.y);
  }
  await keypadType(page, info, '20');

  // 土地タブ：辺の長さを入力し、対角線を消す（角度は未入力 → 仮の形）
  await press(page, info, isMobile(info) ? 'mtab-land' : 'tab-land');
  for (let i = 0; i < 4; i++) {
    if (isMobile(info)) {
      await press(page, info, `side-${i}`);
      await press(page, info, 'kp-clear');
      await keypadType(page, info, IRR_SIDES[i]);
    } else {
      await page.getByTestId(`side-${i}`).fill(IRR_SIDES[i]);
      await page.getByTestId(`side-${i}`).press('Enter');
    }
  }
  await press(page, info, 'land-tab-diagonals');
  const del = page.getByTitle('対角線を削除');
  if (isMobile(info)) await del.tap();
  else await del.click();
  await expect(page.getByTestId('solve-status')).toHaveAttribute('data-status', 'underdetermined');

  // 下絵タブ → 図面を下絵に合わせる
  await press(page, info, isMobile(info) ? 'mtab-underlay' : 'tab-underlay');
  await press(page, info, 'ul-shape');
  await expect(page.getByTestId('shape-tools')).toBeVisible();
  await press(page, info, 'zoom-fit');
  await settle(page);
  const imgBefore = await page.getByTestId('underlay-image').boundingBox();
  await page.screenshot({ path: `/tmp/shots/shape-0-${info.project.name}.png` });

  // ① 図面全体をドラッグして、A を写真の A に重ねる（写真は動かない）
  const a0 = await centerOf(page, 'shape-vertex-A');
  const c0 = await centerOf(page, 'shape-vertex-C');
  const pa = await screenOf(page, IRR[0]);
  const grab = { x: (a0.x + c0.x) / 2, y: (a0.y + c0.y) / 2 };
  await drag(page, info, grab, { x: grab.x + pa.x - a0.x, y: grab.y + pa.y - a0.y });
  await page.waitForTimeout(200);
  const imgAfter = await page.getByTestId('underlay-image').boundingBox();
  expect(Math.abs(imgAfter!.x - imgBefore!.x)).toBeLessThan(1);
  expect(Math.abs(imgAfter!.y - imgBefore!.y)).toBeLessThan(1);
  const a1 = await centerOf(page, 'shape-vertex-A');
  expect(Math.hypot(a1.x - pa.x, a1.y - pa.y)).toBeLessThan(3);

  // ② 頂点 C・D を写真の角へドラッグ → 入力した辺の長さのまま、角度が写真に合う
  for (const [name, k] of [['C', 2], ['D', 3]] as const) {
    const from = await centerOf(page, `shape-vertex-${name}`);
    const to = await screenOf(page, IRR[k]);
    await drag(page, info, from, to);
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: `/tmp/shots/shape-1-${info.project.name}.png` });
  const px = (await page.getByTestId('underlay-image').boundingBox())!.width / 2000; // 画面px / 画像px
  for (const [k, name] of ['A', 'B', 'C', 'D'].entries()) {
    const h = await centerOf(page, `shape-vertex-${name}`);
    const t = await screenOf(page, IRR[k]);
    // 写真の角との差：画像上 0.25m（20px）未満
    const err = Math.hypot(h.x - t.x, h.y - t.y) / px;
    console.log(`[${info.project.name}] 頂点${name} 写真とのずれ ${(err / 80).toFixed(3)}m`);
    expect(err, name).toBeLessThan(20);
  }

  // ③ 確定すると角度が入力欄に入り、形が確定する（辺は入力値のまま）
  await press(page, info, 'underlay-tool-done');
  await ensurePanel(page, info);
  await press(page, info, 'accept-preview');
  await press(page, info, isMobile(info) ? 'mtab-land' : 'tab-land');
  await expect(page.getByTestId('solve-status')).toHaveAttribute('data-status', 'exact');
  await press(page, info, 'land-tab-sides');
  await expect(page.getByTestId('side-1')).toHaveValue('13.2382');
  await press(page, info, 'land-tab-angles');
  for (let i = 0; i < 4; i++) {
    const v = await page.getByTestId(`angle-${i}`).inputValue();
    const d = v.match(/^(\d+)°(\d+)′([\d.]+)″/);
    const deg = d ? Number(d[1]) + Number(d[2]) / 60 + Number(d[3]) / 3600 : Number(v);
    expect(Math.abs(deg - IRR_ANGLES[i]), `角${'ABCD'[i]} ${v}`).toBeLessThan(0.6);
  }
});

test('形合わせ：青い丸で図面だけを回転（写真は動かない）・元に戻せる', async ({ page }, info) => {
  await importFile(page, info, 'survey.png');
  await press(page, info, 'ul-shape');
  await press(page, info, 'zoom-fit');
  await settle(page);
  const img0 = (await page.getByTestId('underlay-image').boundingBox())!;
  const b0 = await centerOf(page, 'shape-vertex-B');
  const r = await centerOf(page, 'shape-rotate');
  await drag(page, info, r, { x: r.x + 60, y: r.y + 10 });
  await page.waitForTimeout(200);
  const img1 = (await page.getByTestId('underlay-image').boundingBox())!;
  expect(Math.abs(img1.x - img0.x) + Math.abs(img1.y - img0.y) + Math.abs(img1.width - img0.width)).toBeLessThan(1.5);
  const b1 = await centerOf(page, 'shape-vertex-B');
  expect(Math.hypot(b1.x - b0.x, b1.y - b0.y)).toBeGreaterThan(10);
  // 元に戻す：図面の位置が戻る（下絵の配置が戻り、視点は全体表示で確認）
  await press(page, info, 'underlay-tool-done');
  await press(page, info, 'undo');
  await ensurePanel(page, info);
  await press(page, info, 'ul-shape');
  await press(page, info, 'zoom-fit');
  await settle(page);
  const b2 = await centerOf(page, 'shape-vertex-B');
  const img2 = (await page.getByTestId('underlay-image').boundingBox())!;
  // 全体表示後の写真上での B の位置が、回転前と同じ
  const rel = (b: { x: number; y: number }, im: { x: number; y: number; width: number; height: number }) => ({ u: (b.x - im.x) / im.width, v: (b.y - im.y) / im.height });
  const q0 = rel(b0, img0), q2 = rel(b2, img2);
  expect(Math.abs(q0.u - q2.u) + Math.abs(q0.v - q2.v)).toBeLessThan(0.01);
});
