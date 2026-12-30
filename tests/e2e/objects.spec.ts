// 柱の大きさ設定と、同じ間隔での自動配置（PC・iPhone）
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const isMobile = (info: TestInfo): boolean => info.project.name !== 'desktop';
async function press(page: Page, info: TestInfo, id: string): Promise<void> {
  const el = page.getByTestId(id);
  if (isMobile(info)) await el.tap();
  else await el.click();
}
async function openTab(page: Page, info: TestInfo, tab: string): Promise<void> {
  if (!isMobile(info)) return press(page, info, `tab-${tab}`);
  // シートが閉じていれば開く（開いていて別のタブならタブを切り替える）
  await press(page, info, `mtab-${tab}`);
  if (!(await page.getByTestId('sheet-scroll').isVisible())) await press(page, info, `mtab-${tab}`);
}
async function setNum(page: Page, info: TestInfo, id: string, v: string): Promise<void> {
  const el = page.getByTestId(id);
  await el.scrollIntoViewIfNeeded();
  if (!isMobile(info)) {
    await el.fill(v);
    await el.press('Enter');
    return;
  }
  await el.tap();
  await expect(page.getByTestId('keypad')).toBeVisible();
  await press(page, info, 'kp-clear');
  for (const ch of v) await press(page, info, ch === '.' ? 'kp-dot' : `kp-${ch}`);
  await press(page, info, 'kp-ok');
  await expect(page.getByTestId('keypad')).toHaveCount(0);
}
/** 図面の見えている部分（パネルに隠れていない上側）をタップ */
async function tapCanvas(page: Page, info: TestInfo): Promise<void> {
  const b = (await page.getByTestId('canvas').boundingBox())!;
  const x = b.x + b.width * 0.5, y = b.y + Math.min(b.height * 0.3, 220);
  if (isMobile(info)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
const columns = (page: Page) => page.locator('[data-hit="obstacle"]');

/** 柱を1本置いて、選択タブで位置を数値で合わせる */
async function placeColumn(page: Page, info: TestInfo, x: string, y: string): Promise<void> {
  await openTab(page, info, 'objects');
  const btn = page.getByTestId('add-obstacle-column');
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await press(page, info, 'add-obstacle-column');
  // iPhone：パネルを閉じて図面をタップできるようにする（開いているタブをもう一度押すと閉じる）
  if (isMobile(info) && (await page.getByTestId('sheet-scroll').isVisible())) await press(page, info, 'mtab-objects');
  const before = await columns(page).count();
  await tapCanvas(page, info);
  await expect(columns(page)).toHaveCount(before + 1);
  await openTab(page, info, 'selection');
  await setNum(page, info, 'sel-x', x);
  await setNum(page, info, 'sel-y', y);
}

test('柱：大きさを設定して置き、置いた柱の間隔を読み取って敷地全体に並べる', async ({ page }, info) => {
  await page.goto('./');
  await press(page, info, 'home-new');
  // 置く大きさ：横0.8m × 縦0.5m
  await openTab(page, info, 'objects');
  await press(page, info, 'add-obstacle-column');
  await expect(page.getByTestId('place-size')).toBeVisible();
  await setNum(page, info, 'place-w', '0.8');
  await setNum(page, info, 'place-h', '0.5');

  // 20m×15m の見本の敷地に、(3,3) (9,3) (3,10) の3本（横6m・縦7m）
  await placeColumn(page, info, '3', '3');
  await expect(page.getByTestId('sel-w')).toHaveValue(/^0\.8/);
  await expect(page.getByTestId('sel-h')).toHaveValue(/^0\.5/);
  await placeColumn(page, info, '9', '3');
  await placeColumn(page, info, '3', '10');
  await expect(columns(page)).toHaveCount(3);

  // 間隔を読み取って格子状に：x=3,9,15 × y=3,10 の6本（x=21・y=17 は敷地外）
  await page.getByTestId('pattern-grid').scrollIntoViewIfNeeded();
  await press(page, info, 'pattern-grid');
  await expect(page.getByTestId('pattern-msg')).toContainText('6.00m × 7.00m');
  await expect(columns(page)).toHaveCount(6);
  // 元に戻す
  await press(page, info, 'undo');
  await expect(columns(page)).toHaveCount(3);

  // 間隔と本数を指定：選択中の (3,10) から横2m×4本 → 3本追加
  await setNum(page, info, 'pattern-dx', '2');
  await setNum(page, info, 'pattern-nx', '4');
  await setNum(page, info, 'pattern-dy', '0');
  await expect(page.getByTestId('pattern-array')).toContainText('3本追加');
  await press(page, info, 'pattern-array');
  await expect(columns(page)).toHaveCount(6);
  // 敷地に入るだけ（両方向）：(3,10) から2m間隔で x=1..19 → 新たに x=1,11,13,15,17,19 の6本
  await page.getByTestId('pattern-fill').check();
  await expect(page.getByTestId('pattern-array')).toContainText('6本追加');
  await press(page, info, 'pattern-array');
  await expect(columns(page)).toHaveCount(12);
  await page.screenshot({ path: `/tmp/shots/columns-${info.project.name}.png` });
});
