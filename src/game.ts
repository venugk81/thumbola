export const CALL_DELAY_MS = 8000;

export const PRIZES = [
  { id: 'early5', label: 'Early Five', min: 5 },
  { id: 'line1', label: 'First Line', min: 5 },
  { id: 'line2', label: 'Second Line', min: 5 },
  { id: 'line3', label: 'Third Line', min: 5 },
  { id: 'full', label: 'Full House', min: 15 },
] as const;

export type PrizeId = (typeof PRIZES)[number]['id'];
export type Phase = 'ready' | 'playing' | 'over' | 'quit';

/** Pure game state. No DOM, no timers: the UI calls tick() every 100 ms. */
export class Game {
  phase: Phase = 'ready';
  result: 'full' | 'exhausted' | null = null;
  called: number[] = [];
  paused = false;
  auto = false;
  elapsed = 0;
  /** prize id -> how many numbers had been called when it was awarded */
  awarded: Partial<Record<PrizeId, number>> = {};
  private bag: number[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    this.phase = 'ready';
    this.result = null;
    this.called = [];
    this.paused = false;
    this.auto = false;
    this.elapsed = 0;
    this.awarded = {};
    this.bag = Array.from({ length: 90 }, (_, i) => i + 1);
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
    }
  }

  get current(): number | undefined {
    return this.called[this.called.length - 1];
  }
  get active(): boolean {
    return this.phase === 'ready' || this.phase === 'playing';
  }
  /** Manual "Play Next" is allowed when not paused and not in auto mode. */
  get canCall(): boolean {
    return this.active && !this.paused && !this.auto && this.bag.length > 0;
  }
  /** Prizes, Restart and Quit are only available while paused. */
  get allCalled(): boolean {
    return this.called.length === 90;
  }
  get canManage(): boolean {
    return this.phase === 'playing' && this.paused;
  }

  private draw(): number | null {
    const n = this.bag.pop();
    if (n === undefined) return null;
    this.called.push(n);
    this.phase = 'playing';
    this.elapsed = 0;
    if (this.bag.length === 0) {
      // Last number: stay in play, paused, so the host can still award prizes.
      this.auto = false;
      this.paused = true;
    }
    return n;
  }

  playNext(): number | null {
    return this.canCall ? this.draw() : null;
  }

  toggleAuto(): number | null {
    if (!this.active || this.allCalled) return null;
    this.auto = !this.auto;
    this.elapsed = 0;
    return this.auto && !this.paused ? this.draw() : null;
  }

  togglePause(): void {
    if (this.phase === 'playing' && !this.allCalled) this.paused = !this.paused;
  }

  /** Advance the auto-play clock. Returns a number if one was called. */
  tick(ms: number): number | null {
    if (!this.active || !this.auto || this.paused) return null;
    this.elapsed += ms;
    return this.elapsed >= CALL_DELAY_MS ? this.draw() : null;
  }

  canAward(id: PrizeId): boolean {
    const min = PRIZES.find((p) => p.id === id)!.min;
    return this.canManage && this.awarded[id] === undefined && this.called.length >= min;
  }

  award(id: PrizeId): boolean {
    if (!this.canAward(id)) return false;
    this.awarded[id] = this.called.length;
    if (id === 'full') {
      this.phase = 'over';
      this.result = 'full';
      this.auto = false;
      this.paused = false;
    }
    return true;
  }

  snapshot() {
    return { phase: this.phase, result: this.result, called: this.called, auto: this.auto, awarded: this.awarded, bag: this.bag };
  }

  /** Restore a saved game. A game that was running comes back paused. Returns false if the data is invalid. */
  restore(data: unknown): boolean {
    try {
      const s = data as ReturnType<Game['snapshot']>;
      const valid = (a: unknown): a is number[] => Array.isArray(a) && a.every((n) => Number.isInteger(n) && n >= 1 && n <= 90);
      if (!valid(s.called) || !valid(s.bag)) return false;
      if (new Set([...s.called, ...s.bag]).size !== 90 || s.called.length + s.bag.length !== 90) return false;
      if (!['ready', 'playing', 'over', 'quit'].includes(s.phase)) return false;
      this.phase = s.phase;
      this.result = s.result === 'full' ? 'full' : null;
      this.called = s.called;
      this.bag = s.bag;
      this.auto = this.active && s.auto === true;
      this.paused = this.phase === 'playing';
      this.elapsed = 0;
      this.awarded = {};
      for (const p of PRIZES) {
        const v = (s.awarded as Record<string, unknown>)?.[p.id];
        if (typeof v === 'number') this.awarded[p.id] = v;
      }
      return true;
    } catch {
      return false;
    }
  }

  quit(): void {
    this.phase = 'quit';
    this.auto = false;
    this.paused = false;
  }
}
