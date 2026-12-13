import './style.css';
import { CALL_DELAY_MS, Game, PRIZES, type PrizeId } from './game';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const game = new Game();

/* ---------- settings ---------- */
interface Settings { board: string; called: string; button: string; voice: boolean }
const DEFAULTS: Settings = { board: '#17283f', called: '#f0c05a', button: '#2a9d8f', voice: true };
const KEY = 'tambola-settings-v1';
let settings: Settings = { ...DEFAULTS };
try {
  settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
} catch { /* storage unavailable: use defaults */ }
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
if (!isHex(settings.board)) settings.board = DEFAULTS.board;
if (!isHex(settings.called)) settings.called = DEFAULTS.called;
if (!isHex(settings.button)) settings.button = DEFAULTS.button;
settings.voice = settings.voice !== false;

const GAME_KEY = 'tambola-game-v1';
let restored = false;
try {
  const raw = localStorage.getItem(GAME_KEY);
  if (raw) restored = game.restore(JSON.parse(raw));
} catch { /* ignore */ }
let showWelcome = !restored;
function persist(): void {
  try { localStorage.setItem(GAME_KEY, JSON.stringify(game.snapshot())); } catch { /* ignore */ }
}

let wake: WakeLockSentinel | null = null;
async function syncWake(): Promise<void> {
  try {
    const need = game.active && game.auto;
    if (need && !wake && navigator.wakeLock) {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    } else if (!need && wake) {
      await wake.release();
      wake = null;
    }
  } catch { /* not supported or denied */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncWake(); });

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const inkFor = (hex: string) => (luminance(hex) > 0.55 ? '#1d1500' : '#ffffff');

function applyTheme(): void {
  const s = document.documentElement.style;
  const darkBoard = luminance(settings.board) < 0.5;
  s.setProperty('--board', settings.board);
  s.setProperty('--called', settings.called);
  s.setProperty('--button', settings.button);
  s.setProperty('--called-ink', inkFor(settings.called));
  s.setProperty('--button-ink', inkFor(settings.button));
  s.setProperty('--cell-ink', darkBoard ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.35)');
  s.setProperty('--cell-hi', darkBoard ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.7)');
  s.setProperty('--cell-lo', darkBoard ? 'rgba(0,0,0,.5)' : 'rgba(0,0,0,.28)');
}
function saveSettings(): void {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  applyTheme();
}

/* ---------- build static DOM ---------- */
const grid = $('grid');
const cells: HTMLElement[] = [];
for (let n = 1; n <= 90; n++) {
  const cell = document.createElement('div');
  cell.className = 'cell';
  const disc = document.createElement('div');
  disc.className = 'disc';
  disc.textContent = String(n);
  cell.appendChild(disc);
  grid.appendChild(cell);
  cells[n] = disc;
}
let prizeAudio: AudioContext | null = null;
const prizeBtns = new Map<PrizeId, HTMLButtonElement>();
for (const p of PRIZES) {
  const b = document.createElement('button');
  b.className = 'btn prize';
  b.dataset.id = p.id;
  b.addEventListener('click', async () => {
    let audio: AudioContext | null = null;
    try {
      audio = await enablePrizeAudio();
    } catch (error) {
      console.error('Unable to enable prize audio', error);
    }
    if (p.id === 'full' && !(await confirmAction('Declare Full House?', 'This ends the game and shows the winners screen.', 'Declare Full House'))) return;
    if (game.award(p.id)) {
      if (audio) playPrizeSound(audio, p.id);
      if (game.phase !== 'over') {
        toast(audio ? `${p.label} awarded after ${game.called.length} numbers` : `${p.label} awarded, but sound could not be enabled`);
      } else if (!audio) {
        toast('Full House awarded, but sound could not be enabled');
      }
      render();
    }
  });
  $('prizes').appendChild(b);
  prizeBtns.set(p.id, b);
}

/* ---------- helpers ---------- */
let toastTimer = 0;
function toast(msg: string): void {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 3500);
}

function speak(n: number): void {
  if (!settings.voice || !('speechSynthesis' in window)) return;
  const text = n > 9 ? `${Math.floor(n / 10)}, ${n % 10}. ${n}` : String(n);
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

async function enablePrizeAudio(): Promise<AudioContext | null> {
  if (!window.AudioContext) return null;
  prizeAudio ??= new AudioContext();
  if (prizeAudio.state === 'suspended') await prizeAudio.resume();
  return prizeAudio;
}

function addPrizeTone(
  audio: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  volume: number,
): void {
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(frequency, start);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.linearRampToValueAtTime(volume, start + 0.02);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function addApplause(audio: AudioContext, start: number, duration: number): void {
  const sampleRate = audio.sampleRate;
  const buffer = audio.createBuffer(1, Math.ceil(sampleRate * duration), sampleRate);
  const samples = buffer.getChannelData(0);
  for (let onset = 0.03; onset < duration; onset += 0.07 + Math.random() * 0.12) {
    const tail = 0.045 + Math.random() * 0.07;
    const first = Math.floor(onset * sampleRate);
    const last = Math.min(samples.length, Math.ceil((onset + tail) * sampleRate));
    for (let i = first; i < last; i++) {
      const elapsed = (i - first) / sampleRate;
      samples[i] += (Math.random() * 2 - 1) * Math.exp(-elapsed / (tail / 4)) * 0.4;
    }
  }

  const noise = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const envelope = audio.createGain();
  noise.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1500, start);
  filter.Q.setValueAtTime(0.7, start);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.linearRampToValueAtTime(0.16, start + 0.18);
  envelope.gain.setValueAtTime(0.16, start + duration - 0.18);
  envelope.gain.linearRampToValueAtTime(0.0001, start + duration);
  noise.connect(filter).connect(envelope).connect(audio.destination);
  noise.start(start);
  noise.stop(start + duration);
}

function playPrizeSound(audio: AudioContext, id: PrizeId): void {
  const fullHouse = id === 'full';
  const notes = fullHouse
    ? [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25]
    : [261.63, 329.63, 392, 523.25];
  const noteGap = fullHouse ? 0.15 : 0.16;
  const noteDuration = 0.17;
  const start = audio.currentTime + 0.04;
  notes.forEach((frequency, index) => {
    addPrizeTone(audio, frequency, start + index * noteGap, noteDuration, 0.12);
  });

  const chordStart = start + notes.length * noteGap;
  const chordDuration = fullHouse ? 2.8 : 0.56;
  const chord = fullHouse
    ? [130.81, 164.81, 196, 261.63, 329.63, 392, 523.25]
    : [261.63, 329.63, 392, 523.25, 659.25];
  chord.forEach((frequency) => {
    addPrizeTone(audio, frequency, chordStart, chordDuration, fullHouse ? 0.03 : 0.045);
  });
  if (fullHouse) addApplause(audio, chordStart, chordDuration);
}

function confirmAction(title: string, text: string, ok: string): Promise<boolean> {
  const d = $<HTMLDialogElement>('confirm');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = ok;
  return new Promise((resolve) => {
    d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
    d.returnValue = 'no';
    d.showModal();
  });
}

function onCalled(n: number | null): void {
  if (n === null) return;
  speak(n);
  render();
}

function confetti(host: HTMLElement): void {
  const colors = [settings.called, '#ffffff', settings.button, '#ff6b6b'];
  for (let i = 0; i < 70; i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = `${Math.random() * 2}s`;
    c.style.animationDuration = `${3 + Math.random() * 3}s`;
    host.appendChild(c);
  }
}

/* ---------- render ---------- */
let lastPhase = game.phase;

function render(): void {
  const called = new Set(game.called);
  const cur = game.current;
  cells.forEach((d, n) => {
    if (!d) return;
    d.classList.toggle('called', called.has(n));
    d.classList.toggle('latest', n === cur && game.active);
  });

  const curEl = $('current');
  curEl.textContent = cur === undefined ? '' : String(cur);
  curEl.classList.toggle('called', cur !== undefined);
  $('recent').replaceChildren(
    ...game.called.slice(-7, -1).reverse().map((n) => {
      const w = document.createElement('div');
      w.className = 'mini-wrap';
      const d = document.createElement('div');
      d.className = 'disc called';
      d.textContent = String(n);
      w.appendChild(d);
      return w;
    }),
  );
  $('count').textContent = String(game.called.length);

  const auto = $<HTMLButtonElement>('auto');
  auto.disabled = showWelcome || !game.active || game.allCalled;
  auto.textContent = game.auto ? 'Auto Play: On' : 'Auto Play';
  auto.setAttribute('aria-pressed', String(game.auto));
  auto.classList.toggle('on', game.auto);
  $<HTMLButtonElement>('next').disabled = showWelcome || !game.canCall;
  const pause = $<HTMLButtonElement>('pause');
  pause.disabled = showWelcome || game.phase !== 'playing' || game.allCalled;
  pause.textContent = game.paused ? 'Resume' : 'Pause';
  pause.classList.toggle('on', game.paused);

  for (const p of PRIZES) {
    const b = prizeBtns.get(p.id)!;
    const at = game.awarded[p.id];
    b.disabled = showWelcome || !game.canAward(p.id);
    b.title = at === undefined ? `Available after ${p.min} numbers are called` : '';
    b.classList.toggle('won', at !== undefined);
    b.textContent = at !== undefined ? `${p.label} \u2713 (#${at})` : p.label;
  }
  $<HTMLButtonElement>('restart').disabled = showWelcome || !game.canManage;
  $<HTMLButtonElement>('quit').disabled = game.phase === 'playing' && !game.paused;

  renderOverlay();
  updateEta();
  lastPhase = game.phase;
  if (!showWelcome) persist();
  void syncWake();
}

function renderOverlay(): void {
  const o = $('overlay');
  const finished = game.phase === 'over' || game.phase === 'quit';
  const welcome = showWelcome && game.phase === 'ready';
  o.hidden = !finished && !welcome;
  if (!finished && !welcome) { o.replaceChildren(); return; }
  if (lastPhase === game.phase && o.childElementCount) return;
  o.replaceChildren();

  const wrap = document.createElement('div');
  wrap.className = 'end';
  const h = document.createElement('h2');
  const sub = document.createElement('p');
  if (welcome) {
    h.textContent = 'Welcome to Tambola';
    sub.textContent = 'Get ready to play!';
  } else if (game.phase === 'quit') {
    h.textContent = 'Game ended';
    sub.textContent = `${game.called.length} numbers were called.`;
  } else if (game.result === 'full') {
    h.textContent = 'Full House!';
    sub.textContent = 'Congratulations to the winners! What a game.';
    confetti(o);
  } else {
    h.textContent = 'All 90 numbers called';
    sub.textContent = 'Thanks for playing.';
  }
  const list = document.createElement('ul');
  for (const p of PRIZES) {
    const at = game.awarded[p.id];
    if (at !== undefined) {
      const li = document.createElement('li');
      li.textContent = `${p.label} \u2013 after ${at} numbers`;
      list.appendChild(li);
    }
  }
  const play = document.createElement('button');
  play.className = 'glow';
  play.textContent = 'Play New Game';
  play.addEventListener('click', startNewGame);
  wrap.append(h, sub, list, play);
  o.appendChild(wrap);
}

function startNewGame(): void {
  const audio = enablePrizeAudio();
  showWelcome = false;
  game.reset();
  render();
  void audio.then((context) => {
    if (context) playGameStartSound(context);
    else toast('Game started, but sound could not be enabled');
  }).catch((error: unknown) => {
    console.error('Unable to play game-start sound', error);
    toast('Game started, but sound could not be enabled');
  });
}

function playGameStartSound(audio: AudioContext): void {
  const start = audio.currentTime + 0.04;
  const notes = [523.25, 659.25, 783.99];
  notes.forEach((frequency, index) => {
    addPrizeTone(audio, frequency, start + index * 0.12, 0.14, 0.1);
  });
  const chordStart = start + notes.length * 0.12;
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency) => {
    addPrizeTone(audio, frequency, chordStart, 0.45, 0.04);
  });
}

function updateEta(): void {
  const eta = $('eta');
  const bar = $('bar');
  if (!game.active) { eta.textContent = 'Game over'; bar.style.width = '0'; return; }
  if (showWelcome && game.phase === 'ready') { eta.textContent = 'Welcome: start a new game'; bar.style.width = '0'; return; }
  if (game.phase === 'ready' && !game.auto) eta.textContent = 'Ready: press Play Next or Auto Play';
  else if (game.allCalled) eta.textContent = 'All 90 called: award prizes or restart';
  else if (game.paused) eta.textContent = 'Paused: check tickets';
  else if (game.auto) eta.textContent = `Next number in ${Math.ceil((CALL_DELAY_MS - game.elapsed) / 1000)}s`;
  else eta.textContent = 'Manual mode';
  bar.style.width = game.auto && !game.paused ? `${(game.elapsed / CALL_DELAY_MS) * 100}%` : '0';
}

/* ---------- events ---------- */
$('auto').addEventListener('click', () => { const n = game.toggleAuto(); if (n !== null) speak(n); render(); });
$('next').addEventListener('click', () => onCalled(game.playNext()));
$('pause').addEventListener('click', () => { game.togglePause(); render(); });

$('restart').addEventListener('click', async () => {
  if (await confirmAction('Restart game?', 'All called numbers and awarded prizes will be cleared and a new game will start.', 'Restart')) {
    game.reset();
    render();
  }
});
$('quit').addEventListener('click', async () => {
  if (await confirmAction('Quit game?', 'The current game will end. You can start a new one afterwards.', 'Quit game')) {
    showWelcome = false;
    game.quit();
    render();
  }
});

const sBoard = $<HTMLInputElement>('s-board');
const sCalled = $<HTMLInputElement>('s-called');
const sButton = $<HTMLInputElement>('s-button');
const sVoice = $<HTMLInputElement>('s-voice');
const syncInputs = () => {
  sBoard.value = settings.board; sCalled.value = settings.called;
  sButton.value = settings.button; sVoice.checked = settings.voice;
};
$('settings-open').addEventListener('click', () => { syncInputs(); $<HTMLDialogElement>('settings').showModal(); });
sBoard.addEventListener('input', () => { settings.board = sBoard.value; saveSettings(); });
sCalled.addEventListener('input', () => { settings.called = sCalled.value; saveSettings(); });
sButton.addEventListener('input', () => { settings.button = sButton.value; saveSettings(); });
sVoice.addEventListener('change', () => { settings.voice = sVoice.checked; saveSettings(); });
$('s-reset').addEventListener('click', () => { settings = { ...DEFAULTS, voice: settings.voice }; syncInputs(); saveSettings(); });

/* ---------- clock ---------- */
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = now - last; // real elapsed time, so background throttling doesn't slow the game
  last = now;
  const n = game.tick(dt);
  if (n !== null) onCalled(n); else updateEta();
}, 100);

applyTheme();
render();
if (restored) toast('Game restored. It is paused, press Resume to continue.');
