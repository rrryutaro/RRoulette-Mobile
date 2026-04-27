// デフォルト値とファクトリ関数。
// 新規ルーレット作成、初回起動時の AppState 構築で使用する。

import type {
  AppPreferences,
  AppState,
  Item,
  ItemSet,
  Roulette,
  RouletteSettings,
  UiState
} from './types';
import { SCHEMA_VERSION } from './types';
import { uuid } from './uuid';

export const WIN_HISTORY_LIMIT = 100;

export function defaultSettings(): RouletteSettings {
  return {
    spinDurationMs: 5000,
    doubleStopWindowMs: 400,
    tripleStopWindowMs: 600,
    spinSound: 'click',
    decideSound: 'fanfare',
    textOrientation: 'radial',
    textSizeMode: 'auto',
    textFixedSize: 14,
    textAlign: 'outer',
    markerPosition: 'right',
    markerStyle: 'overlap',
    markerAngleDeg: undefined,
    layoutMode: 'standard',
    randomEachSpin: false,
    spinDirection: 'cw',
    segmentDirection: 'cw'
  };
}

export function defaultPreferences(): AppPreferences {
  return {
    themeMode: 'auto',
    volume: 50,
    showItemProbability: true,
    showItemWinCount: true,
    // Windows 版同等: シャッフル時は分割を独立ランダム (均等は維持しない)
    randomMaintainEvenness: false
  };
}

export function defaultUi(): UiState {
  return {
    itemListCollapsed: false,
    shuffleOrder: null
  };
}

export function makeItem(text: string): Item {
  return {
    text,
    enabled: true,
    probMode: 'default',
    probValue: undefined,
    splitCount: 1
  };
}

export function makeSet(name: string, items?: Item[]): ItemSet {
  return {
    id: uuid(),
    name,
    items: items && items.length > 0 ? items : [makeItem('項目 1'), makeItem('項目 2')]
  };
}

export function makeRoulette(name: string): Roulette {
  const initialSet = makeSet('デフォルト');
  return {
    id: uuid(),
    name,
    sets: [initialSet],
    currentSetId: initialSet.id,
    settings: defaultSettings(),
    winHistory: [],
    visible: true
  };
}

export function makeInitialAppState(): AppState {
  const r = makeRoulette('ルーレット 1');
  return {
    schemaVersion: SCHEMA_VERSION,
    roulettes: [r],
    activeRouletteId: r.id,
    ui: defaultUi(),
    preferences: defaultPreferences()
  };
}
