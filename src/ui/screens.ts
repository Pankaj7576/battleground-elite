/**
 * DOM screen manager — loading, title, HUD and fatal-error surfaces.
 *
 * Kept deliberately separate from the engine: UI is plain DOM, the engine is
 * WebGL. Mixing them would mean the HUD could not be tested without a GL
 * context.
 */

export type ScreenName = 'loading' | 'title' | 'hud' | 'error';

const ALL_SCREENS: ScreenName[] = ['loading', 'title', 'hud', 'error'];

export class Screens {
  private readonly elements = new Map<ScreenName, HTMLElement>();
  private readonly loadingFill: HTMLElement;
  private readonly loadingStatus: HTMLElement;
  private readonly errorMessage: HTMLElement;
  private readonly statsBox: HTMLElement;

  private current: ScreenName | null = null;

  constructor(root: Document = document) {
    const need = (id: string): HTMLElement => {
      const el = root.getElementById(id);
      if (!el) throw new Error(`Missing required UI element #${id}`);
      return el;
    };

    this.elements.set('loading', need('loading-screen'));
    this.elements.set('title', need('title-screen'));
    this.elements.set('hud', need('hud'));
    this.elements.set('error', need('error-screen'));

    this.loadingFill = need('loading-fill');
    this.loadingStatus = need('loading-status');
    this.errorMessage = need('error-message');
    this.statsBox = need('hud-stats');
  }

  /** Show exactly one screen; hide the rest. */
  show(name: ScreenName): void {
    for (const key of ALL_SCREENS) {
      const el = this.elements.get(key);
      if (!el) continue;
      // The HUD is an overlay, not a full-screen panel — it coexists with the
      // canvas rather than replacing another screen.
      el.classList.toggle('hidden', key === 'hud' ? name !== 'hud' : key !== name);
    }
    this.current = name;
  }

  /** The screen currently shown, or `null`. */
  get active(): ScreenName | null {
    return this.current;
  }

  /** Update the loading bar. `progress` is 0..1. */
  setLoading(progress: number, status?: string): void {
    const clamped = Math.max(0, Math.min(1, progress));
    this.loadingFill.style.width = `${(clamped * 100).toFixed(1)}%`;
    if (status) this.loadingStatus.textContent = status;
  }

  /** Surface a fatal error with a human-readable message. */
  showError(message: string): void {
    this.errorMessage.textContent = message;
    this.show('error');
  }

  /** Show or hide the frame-stats corner (profiling only). */
  setStatsVisible(visible: boolean): void {
    this.statsBox.classList.toggle('visible', visible);
  }

  /** Write the frame-stats corner. */
  setStats(text: string): void {
    if (this.statsBox.textContent !== text) this.statsBox.textContent = text;
  }

  /** Toggle the in-game HUD. */
  setHudVisible(visible: boolean): void {
    this.elements.get('hud')?.classList.toggle('hidden', !visible);
    if (visible) this.current = 'hud';
  }
}
