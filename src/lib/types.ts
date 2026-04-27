// 型定義 — スコープ確定書 §4 に準拠
// すべての永続化対象データ構造をここで定義する。

export type RouletteId = string; // UUID v4
export type SetId = string; // UUID v4

export type ProbMode = 'default' | 'fixed' | 'weight';

export type SpinSoundKey = 'snap' | 'click' | 'drum' | 'coin' | 'soft' | 'mute';
export type WinSoundKey = 'bell' | 'fanfare' | 'casino' | 'chime' | 'victory' | 'mute';

export type TextOrientation = 'radial' | 'tangent' | 'horizontal';
export type TextSizeMode = 'auto' | 'fixed';
/** セグメント内のテキスト寄せ。'outer'=外側ぎりぎり (Windows版風) / 'center'=半径方向の中央 */
export type TextAlign = 'center' | 'outer';
export type MarkerPosition = 'top' | 'right' | 'bottom' | 'left' | 'free';
export type MarkerStyle = 'overlap' | 'outside' | 'inside';
export type LayoutMode = 'standard' | 'random';
/** 回転方向 / セグメント並び方向の共通型 */
export type Direction = 'cw' | 'ccw';
/** テーマモード (アプリ全体共通設定) */
export type ThemeMode = 'auto' | 'light' | 'dark';

export interface Item {
  text: string;
  enabled: boolean;
  probMode: ProbMode;
  /** fixed: 0<v<100 ／ weight: 0.25..N（0.5刻み）／ default: 未使用 */
  probValue?: number;
  /** 1..10 — ホイール上での区画分割数 */
  splitCount: number;
  /** カスタムセグメント色 (CSS color, 例 '#ff0000')。未設定ならパレット既定 */
  customColor?: string;
}

export interface ItemSet {
  id: SetId;
  name: string;
  items: Item[];
}

export interface RouletteSettings {
  spinDurationMs: number;
  doubleStopWindowMs: number;
  tripleStopWindowMs: number;
  spinSound: SpinSoundKey;
  decideSound: WinSoundKey;
  textOrientation: TextOrientation;
  textSizeMode: TextSizeMode;
  /** textSizeMode === 'fixed' のときのみ使用。8〜32px */
  textFixedSize: number;
  /** テキスト寄せ位置 (radial 向き時のみ有効)。デフォルト 'outer' */
  textAlign: TextAlign;
  markerPosition: MarkerPosition;
  /** マーカー描画スタイル: overlap=ホイール内側に少し被る (Windows風) / outside=完全外側 */
  markerStyle: MarkerStyle;
  /** markerPosition === 'free' のときのみ有効。0..360 */
  markerAngleDeg?: number;
  layoutMode: LayoutMode;
  randomEachSpin: boolean;
  /** ホイール回転方向。'cw'=時計回り (デフォルト) / 'ccw'=反時計回り */
  spinDirection: Direction;
  /** セグメント並び方向。'cw'=12時から時計回りに配置 (デフォルト) / 'ccw'=反時計回り */
  segmentDirection: Direction;
}

/** アプリ全体共通の設定 (個別ルーレットには紐づかない) */
export interface AppPreferences {
  /** テーマ */
  themeMode: ThemeMode;
  /** 音量 (0..100) — 全ルーレット共通 */
  volume: number;
  /** 項目リストに各項目の現在確率 (%) を表示するか */
  showItemProbability: boolean;
  /** 項目リストに各項目の当選回数 (履歴ベース) を表示するか */
  showItemWinCount: boolean;
  /** ランダム配置時、分割の均等配置を維持するか。
   *  true  = 項目順だけシャッフル、各項目の splits は均等分散を維持
   *  false (デフォルト) = 各 split を独立にランダム配置 (Windows版同等) */
  randomMaintainEvenness: boolean;
}

export interface WinRecord {
  /** ISO 8601 datetime */
  spinAt: string;
  text: string;
  setId: SetId;
}

export interface Roulette {
  id: RouletteId;
  name: string;
  sets: ItemSet[];
  currentSetId: SetId;
  settings: RouletteSettings;
  winHistory: WinRecord[];
  /** グリッド表示するか。false で非表示。最低 1 件は visible である必要がある。 */
  visible: boolean;
}

/** 一時シャッフル順 (Windows版 _pre_shuffle_entries 相当)。 */
export interface ShuffleOrder {
  setId: SetId;
  /** 'item' = 項目順だけシャッフル、splits は buildLayout が均等分散
   *  'split' = 各 split を独立にランダム配置 (項目本体不変、order に重複あり) */
  mode: 'item' | 'split';
  /** 'item': 項目インデックス配列 (重複なし、長さ = items.length)
   *  'split': 項目インデックス配列 (重複あり、各項目が splitCount 回出現) */
  order: number[];
}

/** UI の一時状態（折りたたみ・シャッフル順等）。 */
export interface UiState {
  itemListCollapsed: boolean;
  /** 「今すぐシャッフル」で適用された一時順序。null/未定義は標準順 */
  shuffleOrder: ShuffleOrder | null;
}

export interface AppState {
  schemaVersion: number;
  roulettes: Roulette[];
  activeRouletteId: RouletteId;
  ui: UiState;
  /** アプリ全体共通設定 (テーマ・音量・表示切替・ランダム挙動) */
  preferences: AppPreferences;
}

/** 現在の永続化スキーマバージョン。互換破壊変更時にインクリメントする。 */
export const SCHEMA_VERSION = 1;
