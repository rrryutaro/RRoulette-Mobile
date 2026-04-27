<script lang="ts">
  import BottomSheet from './BottomSheet.svelte';
  import type {
    RouletteSettings,
    SpinSoundKey,
    WinSoundKey,
    TextOrientation,
    TextSizeMode,
    TextAlign,
    MarkerPosition,
    MarkerStyle,
    Direction,
  } from '../lib/types';
  import { defaultSettings } from '../lib/defaults';
  import { soundManager } from '../lib/soundManager';
  import { appState } from '../lib/state.svelte.ts';

  interface Props {
    open: boolean;
    settings: RouletteSettings;
    onsave: (s: RouletteSettings) => void;
    onclose: () => void;
  }

  let { open, settings, onsave, onclose }: Props = $props();

  // 編集中のローカルコピー (open になるたびに settings から複製)
  let local = $state<RouletteSettings>({} as RouletteSettings);

  $effect(() => {
    if (open) {
      local = { ...settings };
    }
  });

  const SPIN_SOUNDS: { key: SpinSoundKey; label: string }[] = [
    { key: 'click', label: 'クリック' },
    { key: 'snap', label: 'スナップ' },
    { key: 'drum', label: 'ドラム' },
    { key: 'coin', label: 'コイン' },
    { key: 'soft', label: 'ソフト' },
    { key: 'mute', label: 'なし' },
  ];

  const WIN_SOUNDS: { key: WinSoundKey; label: string }[] = [
    { key: 'fanfare', label: 'ファンファーレ' },
    { key: 'bell', label: 'ベル' },
    { key: 'casino', label: 'カジノ' },
    { key: 'chime', label: 'チャイム' },
    { key: 'victory', label: 'ビクトリー' },
    { key: 'mute', label: 'なし' },
  ];

  const TEXT_ORIENTATIONS: { key: TextOrientation; label: string }[] = [
    { key: 'radial', label: '放射' },
    { key: 'tangent', label: '接線' },
    { key: 'horizontal', label: '水平' },
  ];

  const TEXT_SIZES: { key: TextSizeMode; label: string }[] = [
    { key: 'auto', label: '自動' },
    { key: 'fixed', label: '固定' },
  ];

  const TEXT_ALIGNS: { key: TextAlign; label: string }[] = [
    { key: 'outer', label: '外側' },
    { key: 'center', label: '中央' },
  ];

  const MARKERS: { key: MarkerPosition; label: string }[] = [
    { key: 'top', label: '上' },
    { key: 'right', label: '右' },
    { key: 'bottom', label: '下' },
    { key: 'left', label: '左' },
  ];

  const MARKER_STYLES: { key: MarkerStyle; label: string }[] = [
    { key: 'inside', label: '内側' },
    { key: 'overlap', label: '少し被る' },
    { key: 'outside', label: '外側' },
  ];

  const DIRECTIONS: { key: Direction; label: string }[] = [
    { key: 'cw', label: '時計回り' },
    { key: 'ccw', label: '反時計回り' },
  ];

  function previewSpin(key: SpinSoundKey): void {
    soundManager.setVolume(appState.preferences.volume);
    soundManager.preview(key);
  }
  function previewWin(key: WinSoundKey): void {
    soundManager.setVolume(appState.preferences.volume);
    soundManager.preview(key);
  }

  function save(): void {
    onsave({ ...local });
    onclose();
  }

  function resetToDefaults(): void {
    if (!confirm('設定を初期値に戻しますか？')) return;
    // randomEachSpin だけは項目リスト側で操作するため現在値を保持する
    const keep = { randomEachSpin: local.randomEachSpin };
    local = { ...defaultSettings(), ...keep };
  }

</script>

<BottomSheet {open} title="設定" {onclose}>
  <!-- 操作 -->
  <section class="group">
    <h3 class="group-title">操作</h3>

    <div class="field">
      <label class="field-label" for="dur">スピン時間: {(local.spinDurationMs / 1000).toFixed(1)} 秒</label>
      <input
        id="dur"
        type="range"
        min="1500"
        max="12000"
        step="100"
        bind:value={local.spinDurationMs}
      />
    </div>

    <div class="field">
      <div class="field-label" id="spin-dir-label">回転方向</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="spin-dir-label">
        {#each DIRECTIONS as o (o.key)}
          <button
            class:active={local.spinDirection === o.key}
            onclick={() => (local.spinDirection = o.key)}
            role="radio"
            aria-checked={local.spinDirection === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
    </div>
  </section>

  <!-- サウンド -->
  <section class="group">
    <h3 class="group-title">サウンド</h3>

    <div class="field">
      <div class="field-label" id="spin-sound-label">スピン音</div>
      <div class="sound-list" role="radiogroup" aria-labelledby="spin-sound-label">
        {#each SPIN_SOUNDS as s (s.key)}
          <div class="sound-row">
            <button
              class="sound-pick"
              class:active={local.spinSound === s.key}
              onclick={() => (local.spinSound = s.key)}
              role="radio"
              aria-checked={local.spinSound === s.key}
            >
              <span class="check">{local.spinSound === s.key ? '●' : '○'}</span>
              <span>{s.label}</span>
            </button>
            {#if s.key !== 'mute'}
              <button
                class="preview-btn"
                onclick={() => previewSpin(s.key)}
                aria-label="試聴"
              >
                ▶
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <div class="field">
      <div class="field-label" id="win-sound-label">決定音</div>
      <div class="sound-list" role="radiogroup" aria-labelledby="win-sound-label">
        {#each WIN_SOUNDS as s (s.key)}
          <div class="sound-row">
            <button
              class="sound-pick"
              class:active={local.decideSound === s.key}
              onclick={() => (local.decideSound = s.key)}
              role="radio"
              aria-checked={local.decideSound === s.key}
            >
              <span class="check">{local.decideSound === s.key ? '●' : '○'}</span>
              <span>{s.label}</span>
            </button>
            {#if s.key !== 'mute'}
              <button
                class="preview-btn"
                onclick={() => previewWin(s.key)}
                aria-label="試聴"
              >
                ▶
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- 表示 -->
  <section class="group">
    <h3 class="group-title">表示</h3>

    <div class="field">
      <div class="field-label" id="text-or-label">文字の向き</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="text-or-label">
        {#each TEXT_ORIENTATIONS as o (o.key)}
          <button
            class:active={local.textOrientation === o.key}
            onclick={() => (local.textOrientation = o.key)}
            role="radio"
            aria-checked={local.textOrientation === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="field">
      <div class="field-label" id="text-sz-label">文字サイズ</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="text-sz-label">
        {#each TEXT_SIZES as o (o.key)}
          <button
            class:active={local.textSizeMode === o.key}
            onclick={() => (local.textSizeMode = o.key)}
            role="radio"
            aria-checked={local.textSizeMode === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
      {#if local.textSizeMode === 'fixed'}
        <div style="margin-top: var(--space-sm);">
          <label class="field-label" for="text-sz-fixed">固定サイズ: {local.textFixedSize}px</label>
          <input
            id="text-sz-fixed"
            type="range"
            min="8"
            max="32"
            step="1"
            bind:value={local.textFixedSize}
          />
        </div>
      {/if}
    </div>

    <div class="field">
      <div class="field-label" id="text-align-label">文字寄せ (放射時)</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="text-align-label">
        {#each TEXT_ALIGNS as o (o.key)}
          <button
            class:active={local.textAlign === o.key}
            onclick={() => (local.textAlign = o.key)}
            role="radio"
            aria-checked={local.textAlign === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
      <p class="field-hint">外側＝文字右端を外周ぎりぎり (大きく出せる)、中央＝半径方向の中央</p>
    </div>

    <div class="field">
      <div class="field-label" id="marker-label">マーカー位置</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="marker-label">
        {#each MARKERS as o (o.key)}
          <button
            class:active={local.markerPosition === o.key}
            onclick={() => (local.markerPosition = o.key)}
            role="radio"
            aria-checked={local.markerPosition === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="field">
      <div class="field-label" id="marker-style-label">マーカー描画</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="marker-style-label">
        {#each MARKER_STYLES as o (o.key)}
          <button
            class:active={local.markerStyle === o.key}
            onclick={() => (local.markerStyle = o.key)}
            role="radio"
            aria-checked={local.markerStyle === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="field">
      <div class="field-label" id="seg-dir-label">セグメント並び方向</div>
      <div class="seg-group" role="radiogroup" aria-labelledby="seg-dir-label">
        {#each DIRECTIONS as o (o.key)}
          <button
            class:active={local.segmentDirection === o.key}
            onclick={() => (local.segmentDirection = o.key)}
            role="radio"
            aria-checked={local.segmentDirection === o.key}
          >
            {o.label}
          </button>
        {/each}
      </div>
    </div>

  </section>

  <div class="reset-row">
    <button class="reset-btn" onclick={resetToDefaults}>初期値に戻す</button>
  </div>

  <div class="actions">
    <button class="cancel" onclick={onclose}>キャンセル</button>
    <button class="save" onclick={save}>保存</button>
  </div>

  <div class="build-info">
    <div>{__APP_VERSION__}</div>
  </div>
</BottomSheet>

<style>
  .group {
    margin-bottom: var(--space-xl);
  }

  .group-title {
    margin: 0 0 var(--space-sm);
    padding-bottom: 6px;
    border-bottom: 1px solid var(--color-border);
    font-size: var(--font-size-sm);
    font-weight: 700;
    color: var(--color-accent);
    letter-spacing: 0.04em;
  }

  .field {
    margin-bottom: var(--space-md);
  }

  .field-label {
    display: block;
    font-size: var(--font-size-sm);
    font-weight: 600;
    color: var(--color-fg-muted);
    margin-bottom: var(--space-sm);
  }

  .field-hint {
    margin: 6px 0 0;
    font-size: 11px;
    color: var(--color-fg-muted);
    line-height: 1.4;
  }

  input[type='range'] {
    width: 100%;
    accent-color: var(--color-accent);
  }

  .seg-group {
    display: flex;
    gap: 3px;
    background: var(--color-border);
    padding: 3px;
    border-radius: var(--radius-sm);
  }

  .seg-group button {
    flex: 1;
    padding: 8px 4px;
    font-size: var(--font-size-sm);
    font-weight: 500;
    border-radius: 6px;
    color: var(--color-fg-muted);
  }

  .seg-group button.active {
    background: var(--color-bg);
    color: var(--color-fg);
    box-shadow: var(--shadow-sm);
    font-weight: 700;
  }

  .sound-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sound-row {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: 4px;
    background: var(--color-bg);
    border-radius: var(--radius-sm);
  }

  .sound-pick {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: 10px var(--space-sm);
    text-align: left;
    border-radius: 6px;
    color: var(--color-fg);
    font-size: var(--font-size-base);
  }

  .sound-pick.active {
    background: rgba(233, 69, 96, 0.1);
    font-weight: 600;
  }

  .check {
    color: var(--color-accent);
    width: 16px;
    text-align: center;
    flex-shrink: 0;
  }

  .preview-btn {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-border);
    border-radius: var(--radius-sm);
    font-size: 12px;
    color: var(--color-fg);
    flex-shrink: 0;
  }

  .preview-btn:active {
    background: var(--color-accent);
    color: var(--color-accent-fg);
  }

  .reset-row {
    margin-top: var(--space-md);
    text-align: center;
  }

  .reset-btn {
    font-size: var(--font-size-sm);
    color: var(--color-fg-muted);
    padding: 8px 16px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
  }

  .reset-btn:active {
    background: var(--color-border);
  }

  .actions {
    display: flex;
    gap: var(--space-sm);
    margin-top: var(--space-md);
  }

  .actions button {
    flex: 1;
    padding: 12px;
    border-radius: var(--radius-sm);
    font-weight: 600;
    font-size: var(--font-size-base);
  }

  .cancel {
    background: var(--color-border);
    color: var(--color-fg);
  }

  .save {
    background: var(--color-accent);
    color: var(--color-accent-fg);
  }

  .build-info {
    margin-top: var(--space-lg);
    padding-top: var(--space-md);
    border-top: 1px solid var(--color-border);
    font-size: 11px;
    color: var(--color-fg-muted);
    line-height: 1.6;
    font-family: ui-monospace, 'SFMono-Regular', monospace;
  }
</style>
