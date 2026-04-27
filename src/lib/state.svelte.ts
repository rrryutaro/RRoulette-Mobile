// グローバル状態 — Svelte 5 runes ベースのリアクティブストア。
//
// 利用イメージ:
//   import { appState, initState, activeRoulette } from '$lib/state.svelte';
//   await initState();
//   const r = activeRoulette();   // 派生
//
// 状態変更後は persister.markDirty() が自動的に呼ばれる（mutation ヘルパ経由）。

import type { AppPreferences, AppState, Item, ItemSet, Roulette, RouletteId, SetId, ThemeMode } from './types';
import { makeInitialAppState, makeItem, makeRoulette, makeSet } from './defaults';
import { enforceInvariants } from './invariants';
import { loadState } from './db';
import { createPersister, type Persister } from './persistence';
import { SpinEngine, type SpinPhase } from './spinEngine';
import { buildLayoutForSet, generateRandomSplitOrder } from './wheelLayout';
import { soundManager } from './soundManager';
import { uuid } from './uuid';

// ─────────────────────────────────────────────────────────
//  リアクティブ状態
// ─────────────────────────────────────────────────────────

export const appState = $state<AppState>(makeInitialAppState());

let persister: Persister | null = null;
let initialized = false;

// ─────────────────────────────────────────────────────────
//  初期化
// ─────────────────────────────────────────────────────────

export async function initState(): Promise<void> {
  if (initialized) return;
  const stored = await loadState();
  const initial = stored ? enforceInvariants(stored) : makeInitialAppState();
  // 既存 reactive オブジェクトに上書きするため Object.assign を使う
  Object.assign(appState, initial);
  appState.roulettes = initial.roulettes;
  persister = createPersister(() => snapshot());
  initialized = true;
}

/** 永続化用の plain object スナップショットを返す。 */
function snapshot(): AppState {
  return JSON.parse(JSON.stringify(appState)) as AppState;
}

/** 状態変更後に呼び出す。debounce 自動保存される。 */
export function notifyChange(): void {
  enforceInvariants(appState);
  persister?.markDirty();
}

/** 強制保存（離脱直前など）。 */
export async function flushState(): Promise<void> {
  await persister?.flush();
}

// ─────────────────────────────────────────────────────────
//  JSON エクスポート / インポート (scope §8.3)
// ─────────────────────────────────────────────────────────

/** 現在の AppState を整形済み JSON 文字列にエクスポート */
export function exportAppStateJson(): string {
  return JSON.stringify(snapshot(), null, 2);
}

/** JSON 文字列を AppState としてインポート (現在の状態を上書き)。
 *  成功時 true、形式不正・読み込み失敗時 false。 */
export async function importAppStateJson(json: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return false;
    if (!Array.isArray(parsed.roulettes) || parsed.roulettes.length === 0) {
      return false;
    }
    // 既存ランタイムを全クリーンアップ (古い engine が残らないように)
    for (const id of Array.from(runtimes.keys())) {
      cleanupRuntime(id);
    }
    const validated = enforceInvariants(parsed as AppState);
    Object.assign(appState, validated);
    appState.roulettes = validated.roulettes;
    appState.activeRouletteId = validated.activeRouletteId;
    appState.ui = validated.ui;
    notifyChange();
    await flushState();
    return true;
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────────────────
//  派生ヘルパ（Svelte 5 では $derived で利用想定）
// ─────────────────────────────────────────────────────────

export function activeRoulette(): Roulette {
  const r = appState.roulettes.find((x) => x.id === appState.activeRouletteId);
  if (!r) {
    // enforceInvariants 済みなら通常到達しない
    throw new Error(`activeRouletteId not found: ${appState.activeRouletteId}`);
  }
  return r;
}

// ─────────────────────────────────────────────────────────
//  RouletteRuntime: 各ルーレットの実行時状態 (回転角・SpinPhase・SpinEngine)
//  グリッド表示で複数ルーレットが独立してスピンするための土台
// ─────────────────────────────────────────────────────────

export class RouletteRuntime {
  wheelAngle = $state(0);
  spinPhase = $state<SpinPhase>('idle');
  winnerText = $state('');
  winnerVisible = $state(false);
  engine: SpinEngine;

  constructor(public id: RouletteId) {
    this.engine = new SpinEngine({
      onAngleUpdate: (a) => {
        this.wheelAngle = a;
      },
      onComplete: (_, text) => {
        const r = appState.roulettes.find((x) => x.id === this.id);
        this.winnerText = text;
        this.spinPhase = 'done';
        this.winnerVisible = true;
        if (r) {
          soundManager.setVolume(appState.preferences.volume);
          soundManager.playWin(r.settings.decideSound);
          // 履歴記録
          const cur =
            r.sets.find((s) => s.id === r.currentSetId) ?? r.sets[0];
          if (cur) {
            r.winHistory = [
              { spinAt: new Date().toISOString(), text, setId: cur.id },
              ...r.winHistory,
            ].slice(0, 100);
          }
          notifyChange();
        }
      },
      onTick: () => {
        const r = appState.roulettes.find((x) => x.id === this.id);
        if (r) soundManager.playSpin(r.settings.spinSound, 0.6);
      },
    });
  }
}

const runtimes = new Map<RouletteId, RouletteRuntime>();

/** ルーレット ID から runtime を取得 (初回はインスタンス化) */
export function rt(id: RouletteId): RouletteRuntime {
  let r = runtimes.get(id);
  if (!r) {
    r = new RouletteRuntime(id);
    runtimes.set(id, r);
  }
  return r;
}

function cleanupRuntime(id: RouletteId): void {
  const r = runtimes.get(id);
  if (r) {
    r.engine.reset();
    runtimes.delete(id);
  }
}

/** 指定ルーレットを 1 回スピン開始。idle 状態でなければ false を返す。 */
export function spinRoulette(id: RouletteId): boolean {
  const r = appState.roulettes.find((x) => x.id === id);
  if (!r) return false;
  const runtime = rt(id);
  if (runtime.spinPhase !== 'idle') return false;

  soundManager.init(import.meta.env.BASE_URL);
  soundManager.setVolume(appState.preferences.volume);

  const set = r.sets.find((s) => s.id === r.currentSetId) ?? r.sets[0];

  // randomEachSpin: スピンごとに shuffleOrder を再生成
  if (r.settings.randomEachSpin) {
    shuffleSetForCurrent(set.id);
  }

  const layout = buildLayoutForSet(set.items, set.id, appState.ui.shuffleOrder);

  runtime.winnerVisible = false;
  runtime.winnerText = '';
  if (
    runtime.engine.start(
      layout,
      r.settings.markerPosition,
      r.settings.markerAngleDeg,
      r.settings.spinDurationMs,
      r.settings.segmentDirection,
      r.settings.spinDirection,
    )
  ) {
    runtime.spinPhase = 'spinning';
    return true;
  }
  return false;
}

/** 内部: シャッフル順 (split モード) を生成して shuffleOrder にセット */
function shuffleSetForCurrent(setId: SetId): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  if (!s) return;
  const maintain = appState.preferences.randomMaintainEvenness;
  const order = generateRandomSplitOrder(s.items, maintain);
  appState.ui.shuffleOrder = { setId, mode: 'split', order };
  notifyChange();
}

/** すべての visible なルーレットを同時にスピン開始。
 *  'done' 状態 (結果オーバーレイ表示中) のものは dismiss してから再スピン。 */
export function spinAll(): void {
  for (const r of appState.roulettes) {
    if (!r.visible) continue;
    const runtime = rt(r.id);
    if (runtime.spinPhase === 'done') dismissResult(r.id);
    spinRoulette(r.id);
  }
}

/** ルーレットの spinPhase を idle に戻す (結果オーバーレイを閉じる) */
export function dismissResult(id: RouletteId): void {
  const runtime = rt(id);
  runtime.winnerVisible = false;
  runtime.winnerText = '';
  runtime.engine.reset();
  runtime.spinPhase = 'idle';
}

/** preferences を部分更新 (アプリ全体設定の汎用更新) */
export function updatePreferences(patch: Partial<AppPreferences>): void {
  appState.preferences = { ...appState.preferences, ...patch };
  // 音量変更は即時反映
  if (typeof patch.volume === 'number') {
    soundManager.setVolume(patch.volume);
  }
  notifyChange();
}

/** テーマモード変更 (互換ヘルパ) */
export function setThemeMode(mode: ThemeMode): void {
  if (appState.preferences.themeMode === mode) return;
  updatePreferences({ themeMode: mode });
}

/** ルーレット表示 ON/OFF (最低 1 件は visible を保つ) */
export function setRouletteVisible(id: RouletteId, visible: boolean): void {
  const r = appState.roulettes.find((x) => x.id === id);
  if (!r) return;
  if (!visible) {
    const visibleCount = appState.roulettes.filter((x) => x.visible).length;
    if (visibleCount <= 1 && r.visible) return;
  }
  r.visible = visible;
  notifyChange();
}

export function setActiveRoulette(id: RouletteId): void {
  if (!appState.roulettes.some((r) => r.id === id)) return;
  if (appState.activeRouletteId === id) return;
  appState.activeRouletteId = id;
  // ルーレット切替時は一時シャッフル順をクリア
  appState.ui.shuffleOrder = null;
  notifyChange();
}

// ─────────────────────────────────────────────────────────
//  ルーレット CRUD
// ─────────────────────────────────────────────────────────

/** 新規ルーレットを追加してアクティブに切替。新規 id を返す */
export function addRoulette(name: string): RouletteId {
  const trimmed = name.trim() || `ルーレット ${appState.roulettes.length + 1}`;
  const r = makeRoulette(trimmed);
  appState.roulettes = [...appState.roulettes, r];
  appState.activeRouletteId = r.id;
  appState.ui.shuffleOrder = null;
  notifyChange();
  return r.id;
}

export function renameRoulette(id: RouletteId, name: string): void {
  const r = appState.roulettes.find((x) => x.id === id);
  const trimmed = name.trim();
  if (!r || !trimmed) return;
  r.name = trimmed;
  notifyChange();
}

/** ルーレットを複製。新しい id を返す (アクティブにはしない、表示状態と設定はコピー) */
export function duplicateRoulette(id: RouletteId): RouletteId | null {
  const orig = appState.roulettes.find((r) => r.id === id);
  if (!orig) return null;
  // 新セット ID マップを作る
  const newSets = orig.sets.map((s) => ({
    id: uuid(),
    name: s.name,
    items: s.items.map((it) => ({ ...it })),
  }));
  // 元 currentSetId に対応する新 set 取得
  const origCurIdx = orig.sets.findIndex((s) => s.id === orig.currentSetId);
  const newCurrentSetId =
    newSets[origCurIdx >= 0 ? origCurIdx : 0]?.id ?? newSets[0].id;
  const cloned: Roulette = {
    id: uuid(),
    name: `${orig.name} (コピー)`,
    sets: newSets,
    currentSetId: newCurrentSetId,
    settings: { ...orig.settings },
    winHistory: [], // 履歴はコピーしない (新しいルーレットなので別カウント)
    visible: true,
  };
  appState.roulettes = [...appState.roulettes, cloned];
  notifyChange();
  return cloned.id;
}

/** ルーレット削除。最後の 1 件は削除しない (invariant)。 */
export function deleteRoulette(id: RouletteId): void {
  if (appState.roulettes.length <= 1) return;
  appState.roulettes = appState.roulettes.filter((r) => r.id !== id);
  if (appState.activeRouletteId === id) {
    appState.activeRouletteId = appState.roulettes[0].id;
  }
  appState.ui.shuffleOrder = null;
  cleanupRuntime(id);
  notifyChange();
}

export function currentSet(): ItemSet {
  const r = activeRoulette();
  return r.sets.find((s) => s.id === r.currentSetId) ?? r.sets[0];
}

// ─────────────────────────────────────────────────────────
//  セット CRUD
// ─────────────────────────────────────────────────────────

export function setCurrentSet(setId: SetId): void {
  const r = activeRoulette();
  if (!r.sets.some((s) => s.id === setId)) return;
  if (r.currentSetId === setId) return;
  r.currentSetId = setId;
  // 別セットへの切替時は一時シャッフル順をクリア
  appState.ui.shuffleOrder = null;
  notifyChange();
}

/** 新規セットを追加してアクティブに切り替える。新セットの id を返す。 */
export function addSet(name: string): SetId {
  const r = activeRoulette();
  const trimmed = name.trim() || `セット ${r.sets.length + 1}`;
  const newSet = makeSet(trimmed);
  r.sets.push(newSet);
  r.currentSetId = newSet.id;
  notifyChange();
  return newSet.id;
}

export function renameSet(setId: SetId, name: string): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  const trimmed = name.trim();
  if (!s || !trimmed) return;
  s.name = trimmed;
  notifyChange();
}

/** セットを削除。最後の 1 件は削除しない (invariant)。 */
export function deleteSet(setId: SetId): void {
  const r = activeRoulette();
  if (r.sets.length <= 1) return;
  r.sets = r.sets.filter((s) => s.id !== setId);
  if (r.currentSetId === setId) {
    r.currentSetId = r.sets[0].id;
  }
  notifyChange();
}

// ─────────────────────────────────────────────────────────
//  項目 CRUD
// ─────────────────────────────────────────────────────────

/** セット内の項目配列を一括更新 (バルクテキスト編集用)。空配列はデフォルト 1 項目に補正。
 *  項目順が変わるためシャッフル順 (shuffleOrder) はクリアする。 */
export function replaceItems(setId: SetId, items: Item[]): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  if (!s) return;
  s.items = items.length > 0 ? items : [makeItem('項目 1')];
  appState.ui.shuffleOrder = null;
  notifyChange();
}

/** 1 項目を更新 */
export function updateItem(setId: SetId, idx: number, item: Item): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  if (!s || idx < 0 || idx >= s.items.length) return;
  s.items[idx] = item;
  notifyChange();
}

/** 現在のルーレットの勝利履歴を全削除 */
export function clearWinHistory(): void {
  const r = activeRoulette();
  r.winHistory = [];
  notifyChange();
}

/** 項目を 1 つ上 (-1) または下 (+1) に移動する。
 *  順序が変わるためシャッフル順 (shuffleOrder) はクリア。 */
export function moveItem(setId: SetId, idx: number, dir: -1 | 1): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  if (!s) return;
  const newIdx = idx + dir;
  if (newIdx < 0 || newIdx >= s.items.length) return;
  const arr = [...s.items];
  [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
  s.items = arr;
  appState.ui.shuffleOrder = null;
  notifyChange();
}

/** 「今すぐシャッフル」: 項目本体は不変。preferences.randomMaintainEvenness で
 *  - true:  'item' モード (項目順だけ並び替え、splits は均等維持)
 *  - false: 'split' モード (各 split を独立にランダム配置, Windows 同等)
 *  元の順序に戻すには restoreOrder() を呼ぶ。 */
export function shuffleCurrentItems(setId: SetId): void {
  shuffleSetForCurrent(setId);
}

/** シャッフル前の標準順に戻す (shuffleOrder をクリア)。 */
export function restoreOrder(): void {
  if (appState.ui.shuffleOrder !== null) {
    appState.ui.shuffleOrder = null;
    notifyChange();
  }
}

/** 現在 shuffleOrder が適用中かどうか (currentSet と一致しているか)。 */
export function hasShuffleOrder(setId: SetId): boolean {
  const so = appState.ui.shuffleOrder;
  return so !== null && so.setId === setId;
}

/** 項目 ON/OFF。最後の ON 項目は OFF にできない。 */
export function toggleItemEnabled(setId: SetId, idx: number): void {
  const r = activeRoulette();
  const s = r.sets.find((x) => x.id === setId);
  if (!s || idx < 0 || idx >= s.items.length) return;
  const onCount = s.items.filter((it) => it.enabled).length;
  if (s.items[idx].enabled && onCount <= 1) return;
  s.items[idx].enabled = !s.items[idx].enabled;
  notifyChange();
}
