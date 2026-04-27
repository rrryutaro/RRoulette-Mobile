// スピン物理エンジン — RAF ベースのイージングアニメーション
// スコープ確定書 §5.1.1 (スピン開始・早期停止・即時停止) に準拠

import type { MarkerPosition, Direction } from './types';
import { pickWinnerIndex, markerCanvasAngle } from './wheelLayout';
import type { WheelLayout } from './wheelLayout';

export type SpinPhase = 'idle' | 'spinning' | 'done';

export interface SpinCallbacks {
  /** アニメーションフレームごとに呼ばれる */
  onAngleUpdate: (angle: number) => void;
  /** スピン完了時に呼ばれる */
  onComplete: (winnerIndex: number, winnerText: string) => void;
  /** セグメント境界をマーカーが通過するたびに呼ばれる (スピン音用) */
  onTick?: () => void;
}

interface SpinParams {
  startAngle: number;
  endAngle: number;
  startTime: number;
  duration: number;        // 有効総時間 (ms)
  winnerIndex: number;
  winnerText: string;
  rafId: number;
  fast: boolean;           // 2倍速フェーズ
  segmentCount: number;    // 全周のセグメント総数（tick 用）
  prevAngle: number;       // 前フレームの angle（tick 用）
  cfg: PhaseConfig;        // duration に応じたフェーズ設定
}

/** イーズアウト: power 大 → 急速開始・緩やかな減速 */
function easeOut(t: number, power: number): number {
  return 1 - Math.pow(1 - t, power);
}

/** 参照ピーク速度 (rad/s)。一定値を保つことで、duration によらずクルーズの体感速度がほぼ一定になる。 */
const V_PEAK_REF = 18.85; // ≈ 3 RPS

interface PhaseConfig {
  /** ランプアップ区間の時間比率 [0,1] */
  ramp: number;
  /** クルーズ区間の時間比率 */
  cruise: number;
  /** 減速区間の時間比率。ramp + cruise + decel = 1 */
  decel: number;
  /** 減速曲線の強さ。1=線形、大きいほど末尾にロング余韻 (停止位置を予測しづらくする) */
  decelPow: number;
}

/** duration (秒) に応じてフェーズ配分を返す。
 *  - 短時間 (~1s): 短ランプ + 広クルーズ + 急停止 (snappy)
 *  - 中時間 (~5s): バランス
 *  - 長時間 (~9s+): 短クルーズ + 長余韻 (停止位置を予測しづらく)
 *  1〜9 秒の範囲で線形補間。範囲外はクランプ。
 */
function getPhaseConfig(durationSec: number): PhaseConfig {
  const t = Math.max(0, Math.min(1, (durationSec - 1) / 8));
  return {
    ramp: 0.05 + (0.08 - 0.05) * t,
    cruise: 0.75 + (0.30 - 0.75) * t,
    decel: 0.20 + (0.62 - 0.20) * t,
    decelPow: 1.5 + (3.5 - 1.5) * t,
  };
}

/** 進行率 (0..1) を返す。total=1 になるよう V_PEAK を内部で正規化。
 *  - ランプ区間: v(s) = V_PEAK * s/RAMP (0 → V_PEAK の線形ランプ)
 *  - クルーズ区間: v = V_PEAK (一定)
 *  - 減速区間: v(s) = V_PEAK * (1 - s/DECEL)^decelPow
 *    decelPow > 1 で末尾の速度が指数的に 0 に近づき長い余韻が生まれる。
 */
function spinEase(t: number, cfg: PhaseConfig): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const factor =
    cfg.ramp / 2 + cfg.cruise + cfg.decel / (cfg.decelPow + 1);
  const V_PEAK = 1 / factor;
  const cruiseStart = cfg.ramp;
  const cruiseEnd = cfg.ramp + cfg.cruise;
  if (t < cruiseStart) {
    return (V_PEAK * t * t) / (2 * cfg.ramp);
  }
  if (t < cruiseEnd) {
    return (V_PEAK * cfg.ramp) / 2 + V_PEAK * (t - cruiseStart);
  }
  const rampPos = (V_PEAK * cfg.ramp) / 2;
  const cruisePos = rampPos + V_PEAK * cfg.cruise;
  const s = (t - cruiseEnd) / cfg.decel;
  return (
    cruisePos +
    ((V_PEAK * cfg.decel) / (cfg.decelPow + 1)) *
      (1 - Math.pow(1 - s, cfg.decelPow + 1))
  );
}

export class SpinEngine {
  private _angle = 0;
  private _phase: SpinPhase = 'idle';
  private sp: SpinParams | null = null;
  /** タップタイムスタンプ (ダブル/トリプル判定用) */
  private tapTimes: number[] = [];
  private readonly cb: SpinCallbacks;
  /** 1 スピン完了で一度だけ呼ばれる追加コールバック (連続実行 await 用) */
  private oneShot: ((winnerIndex: number, winnerText: string) => void) | null = null;

  constructor(callbacks: SpinCallbacks) {
    this.cb = callbacks;
  }

  /** start() の前に呼ぶと、次の onComplete で一度だけ追加コールバックが走る */
  setOneShotComplete(cb: (winnerIndex: number, winnerText: string) => void): void {
    this.oneShot = cb;
  }

  get angle(): number { return this._angle; }
  get phase(): SpinPhase { return this._phase; }

  /** スピン開始。idle 状態でのみ有効。成功時 true を返す。 */
  start(
    layout: WheelLayout,
    markerPos: MarkerPosition,
    markerDeg: number | undefined,
    durationMs: number,
    segmentDirection: Direction = 'cw',
    spinDirection: Direction = 'cw',
  ): boolean {
    if (this._phase !== 'idle') return false;
    if (layout.segments.length === 0) return false;

    this.tapTimes = [];

    const winnerIdx = pickWinnerIndex(layout.segments);
    const winner = layout.segments[winnerIdx];
    const M = markerCanvasAngle(markerPos, markerDeg);

    // 当選セグメント内のランダム位置
    const segSize = winner.endAngle - winner.startAngle;
    const segOffset = winner.startAngle + segSize * Math.random();
    // セグメント方向に応じた角度: 'ccw' のとき layout 角度を反転
    const segDir = segmentDirection === 'ccw' ? -1 : 1;
    // canvas での着地位置 = rot + segDir * segOffset - π/2 = M
    // → rot = M + π/2 - segDir * segOffset
    const base = M + Math.PI / 2 - segDir * segOffset;
    const start = this._angle;

    // 回転方向に応じて diff を算出 (CW: 加算 / CCW: 減算)
    const spinDir = spinDirection === 'ccw' ? -1 : 1;
    let diff: number;
    if (spinDir === 1) {
      diff = ((base - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    } else {
      diff = ((start - base) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    }
    if (diff < Math.PI * 0.05) diff += Math.PI * 2;

    // フェーズ設定 + 参照速度 → 総距離 N 自然導出
    const durationSec = durationMs / 1000;
    const cfg = getPhaseConfig(durationSec);
    const factor =
      cfg.ramp / 2 + cfg.cruise + cfg.decel / (cfg.decelPow + 1);
    const refTotal = V_PEAK_REF * factor * durationSec;
    const N = Math.max(2, Math.round((refTotal - diff) / (Math.PI * 2)));
    const end = start + spinDir * (N * Math.PI * 2 + diff);

    const now = performance.now();
    this.sp = {
      startAngle: start,
      endAngle: end,
      startTime: now,
      duration: durationMs,
      winnerIndex: winnerIdx,
      winnerText: winner.text,
      rafId: requestAnimationFrame((t) => this.frame(t)),
      fast: false,
      segmentCount: layout.segments.length,
      prevAngle: start,
      cfg,
    };
    this._phase = 'spinning';
    return true;
  }

  /**
   * スピン中のタップを受け取る。
   * - 2 回目のタップ: 2倍速停止
   * - 3 回目のタップ: 即時停止
   */
  tap(doubleWindowMs: number, tripleWindowMs: number): void {
    if (this._phase !== 'spinning' || !this.sp) return;
    const now = performance.now();
    this.tapTimes = this.tapTimes.filter((t) => now - t < tripleWindowMs);
    this.tapTimes.push(now);

    if (this.tapTimes.length >= 3) {
      this.jumpToEnd();
    } else if (this.tapTimes.length >= 2 && !this.sp.fast) {
      // ダブルタップ判定
      const firstTap = this.tapTimes[this.tapTimes.length - 2];
      if (now - firstTap <= doubleWindowMs) {
        this.activateFast();
      }
    }
  }

  /** 2倍速フェーズへ移行: 現在位置から残り時間の半分でゴールへ */
  private activateFast(): void {
    if (!this.sp) return;
    const now = performance.now();
    const elapsed = now - this.sp.startTime;
    const t = Math.min(elapsed / this.sp.duration, 1);
    const curAngle =
      this.sp.startAngle + (this.sp.endAngle - this.sp.startAngle) * spinEase(t, this.sp.cfg);
    const remaining = Math.max(150, this.sp.duration - elapsed);

    cancelAnimationFrame(this.sp.rafId);
    this.sp = {
      ...this.sp,
      startTime: now,
      duration: remaining / 2,
      startAngle: curAngle,
      fast: true,
      rafId: requestAnimationFrame((t2) => this.frame(t2)),
    };
  }

  /** 即時停止: endAngle へジャンプ */
  private jumpToEnd(): void {
    if (!this.sp) return;
    cancelAnimationFrame(this.sp.rafId);
    this._angle = this.sp.endAngle;
    this.cb.onAngleUpdate(this._angle);
    this.finish();
  }

  private frame(now: number): void {
    if (!this.sp) return;
    const { startTime, duration, startAngle, endAngle, fast, segmentCount, prevAngle } = this.sp;
    const t = Math.min((now - startTime) / duration, 1);
    // 通常: 3段カーブ (ramp + cruise + decel) cfg 駆動
    // fast (旧2倍速モード、現在UI未使用): cubic
    const progress = fast ? easeOut(t, 2) : spinEase(t, this.sp.cfg);
    this._angle = startAngle + (endAngle - startAngle) * progress;
    this.cb.onAngleUpdate(this._angle);

    // セグメント境界通過の検出 (平均セグメントサイズベース)
    if (this.cb.onTick && segmentCount > 0) {
      const segSize = (Math.PI * 2) / segmentCount;
      const prevTicks = Math.floor(prevAngle / segSize);
      const curTicks = Math.floor(this._angle / segSize);
      // CW (rot 増加) でも CCW (rot 減少) でも tick 数は絶対値で判定
      const delta = Math.abs(curTicks - prevTicks);
      const ticks = Math.min(5, delta); // フレームレート過剰時のクランプ
      for (let i = 0; i < ticks; i++) this.cb.onTick();
    }
    this.sp.prevAngle = this._angle;

    if (t >= 1) {
      this.finish();
    } else {
      this.sp.rafId = requestAnimationFrame((t2) => this.frame(t2));
    }
  }

  private finish(): void {
    if (!this.sp) return;
    const { winnerIndex, winnerText } = this.sp;
    this.sp = null;
    this._phase = 'done';
    this.cb.onComplete(winnerIndex, winnerText);
    if (this.oneShot) {
      const cb = this.oneShot;
      this.oneShot = null;
      cb(winnerIndex, winnerText);
    }
  }

  /** 状態をリセットして idle に戻す。 */
  reset(): void {
    if (this.sp) {
      cancelAnimationFrame(this.sp.rafId);
      this.sp = null;
    }
    this._phase = 'idle';
    this.tapTimes = [];
  }
}
