// 不変条件の維持: スコープ確定書 §4.2 に準拠。
//   - 各 Roulette.sets は最低 1 個
//   - 各 ItemSet.items は最低 1 個
//   - currentSetId は必ず sets 内に存在
//   - activeRouletteId は必ず roulettes 内に存在
// すべての mutation 後に enforceInvariants(state) を通すことで担保する。

import type { AppState, Roulette } from './types';
import {
  defaultPreferences,
  defaultSettings,
  defaultUi,
  makeItem,
  makeRoulette,
  makeSet,
} from './defaults';

export function enforceInvariants(state: AppState): AppState {
  if (state.roulettes.length === 0) {
    state.roulettes = [makeRoulette('ルーレット 1')];
  }
  for (const r of state.roulettes) {
    enforceRouletteInvariants(r);
  }
  if (!state.roulettes.some((r) => r.id === state.activeRouletteId)) {
    state.activeRouletteId = state.roulettes[0].id;
  }
  // 全ての visible が false になるのを防止 (最低 1 件は表示)
  if (!state.roulettes.some((r) => r.visible)) {
    state.roulettes[0].visible = true;
  }
  // ui の欠落フィールドをデフォルト補完
  state.ui = { ...defaultUi(), ...state.ui };
  // preferences が無い場合の移行: 旧 RouletteSettings.* / 旧 ui.themeMode から救出
  const prefDefaults = defaultPreferences();
  const oldFirstSet = state.roulettes[0]?.settings as unknown as Record<string, unknown> | undefined;
  const oldUiTheme = (state.ui as unknown as { themeMode?: string }).themeMode;
  if (!state.preferences) {
    state.preferences = {
      themeMode:
        (oldUiTheme === 'auto' || oldUiTheme === 'light' || oldUiTheme === 'dark')
          ? oldUiTheme
          : prefDefaults.themeMode,
      volume:
        typeof oldFirstSet?.volume === 'number' ? (oldFirstSet.volume as number) : prefDefaults.volume,
      showItemProbability:
        typeof oldFirstSet?.showItemProbability === 'boolean'
          ? (oldFirstSet.showItemProbability as boolean)
          : prefDefaults.showItemProbability,
      showItemWinCount:
        typeof oldFirstSet?.showItemWinCount === 'boolean'
          ? (oldFirstSet.showItemWinCount as boolean)
          : prefDefaults.showItemWinCount,
      randomMaintainEvenness: prefDefaults.randomMaintainEvenness,
    };
  } else {
    state.preferences = { ...prefDefaults, ...state.preferences };
  }
  // 旧 ui.themeMode を削除 (移行済みなので不要)
  delete (state.ui as unknown as { themeMode?: string }).themeMode;
  // shuffleOrder の妥当性チェック (項目数変化やセット切替で破棄)
  const so = state.ui.shuffleOrder;
  if (so) {
    // 旧データには mode フィールドが無いため 'item' とみなす
    const mode = (so as { mode?: string }).mode === 'split' ? 'split' : 'item';
    let valid = true;
    // setId に対応する set を探す (active かどうかは問わない)
    let foundSet: { items: { splitCount: number; enabled: boolean }[] } | undefined;
    for (const r of state.roulettes) {
      const s = r.sets.find((x) => x.id === so.setId);
      if (s) {
        foundSet = s;
        break;
      }
    }
    if (!foundSet) {
      valid = false;
    } else if (mode === 'item') {
      // item モード: order.length === items.length
      if (so.order.length !== foundSet.items.length) valid = false;
    } else {
      // split モード: order の各値が有効な item index で、合計が enabled な splitCount 合計と一致
      const expected = foundSet.items
        .filter((it) => it.enabled)
        .reduce((s, it) => s + Math.max(1, it.splitCount), 0);
      if (so.order.length !== expected) valid = false;
      else {
        const maxIdx = foundSet.items.length - 1;
        if (so.order.some((i) => i < 0 || i > maxIdx)) valid = false;
      }
    }
    if (!valid) state.ui.shuffleOrder = null;
  }
  return state;
}

function enforceRouletteInvariants(r: Roulette): void {
  if (r.sets.length === 0) {
    r.sets = [makeSet('デフォルト')];
  }
  for (const s of r.sets) {
    if (s.items.length === 0) {
      s.items = [makeItem('項目 1')];
    }
  }
  if (!r.sets.some((s) => s.id === r.currentSetId)) {
    r.currentSetId = r.sets[0].id;
  }
  // 旧スキーマで欠落しているフィールドをデフォルトで補完
  r.settings = { ...defaultSettings(), ...r.settings };
  if (typeof r.visible !== 'boolean') r.visible = true;
}
