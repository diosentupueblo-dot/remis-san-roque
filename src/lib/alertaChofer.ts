// Motor de alerta sonora fuerte y vibración para choferes (Web Audio API + Audio WAV + Vibration API)

let sharedAudioCtx: AudioContext | null = null;
let sharedRingAudio: HTMLAudioElement | null = null;
let sharedRingDataUrl: string | null = null;
let alertIntervalId: number | null = null;
let isAlertActive = false;
let audioUnlockedByGesture = false;
const unlockListeners = new Set<(unlocked: boolean) => void>();

function notifyUnlockChange(unlocked: boolean) {
  for (const cb of unlockListeners) {
    cb(unlocked);
  }
}

export function onDriverAudioUnlockChange(cb: (unlocked: boolean) => void): () => void {
  unlockListeners.add(cb);
  return () => {
    unlockListeners.delete(cb);
  };
}

export function isDriverAudioUnlocked(): boolean {
  if (audioUnlockedByGesture) return true;
  if (sharedAudioCtx && sharedAudioCtx.state === 'running') return true;
  return false;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Genera un timbre WAV PCM en memoria (fuerte y nítido) para respaldo HTMLAudioElement en móviles
 */
function buildDispatchRingWavDataUrl(): string {
  if (sharedRingDataUrl) return sharedRingDataUrl;

  const sampleRate = 22050;
  const durationSec = 1.05;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const tones = [
    { start: 0.0, end: 0.22, f1: 987.77, f2: 1318.51 },
    { start: 0.25, end: 0.48, f1: 1318.51, f2: 1567.98 },
    { start: 0.52, end: 0.74, f1: 987.77, f2: 1318.51 },
    { start: 0.77, end: 1.03, f1: 1567.98, f2: 1975.53 },
  ];

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    let sample = 0;
    for (const tone of tones) {
      if (t >= tone.start && t <= tone.end) {
        const local = t - tone.start;
        const len = tone.end - tone.start;
        const env =
          Math.min(1, local / 0.015) * Math.min(1, (len - local) / 0.025);
        const wave =
          0.6 * Math.sin(2 * Math.PI * tone.f1 * t) +
          0.4 * Math.sin(2 * Math.PI * tone.f2 * t);
        sample = wave * env * 0.92;
        break;
      }
    }
    const int16 = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    view.setInt16(44 + i * 2, int16, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  sharedRingDataUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return sharedRingDataUrl;
}

function getRingAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedRingAudio) {
    sharedRingAudio = new Audio(buildDispatchRingWavDataUrl());
    sharedRingAudio.preload = 'auto';
  }
  return sharedRingAudio;
}

export async function unlockDriverAudio(): Promise<boolean> {
  let unlocked = false;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (ctx.state === 'running') {
        unlocked = true;
      }
    }
  } catch {
    // Ignorar error de AudioContext sin gesto
  }

  try {
    const audioEl = getRingAudioElement();
    if (audioEl && !audioUnlockedByGesture) {
      audioEl.muted = true;
      audioEl.volume = 0;
      const playPromise = audioEl.play();
      if (playPromise) {
        await playPromise;
      }
      audioEl.pause();
      audioEl.currentTime = 0;
      audioEl.muted = false;
      audioEl.volume = 1;
      unlocked = true;
    }
  } catch {
    // Ignorar si todavía falta interacción
  }

  if (unlocked && !audioUnlockedByGesture) {
    audioUnlockedByGesture = true;
    notifyUnlockChange(true);
  }
  return unlocked || audioUnlockedByGesture;
}

function playLoudRingBurst(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([600, 150, 600, 150, 800]);
    }
  } catch {
    // Ignorar si el navegador bloquea vibración sin gesto previo
  }

  // Canal 1: HTMLAudioElement WAV de alto volumen (muy confiable en Android/iOS)
  try {
    const audioEl = getRingAudioElement();
    if (audioEl) {
      audioEl.muted = false;
      audioEl.volume = 1;
      audioEl.currentTime = 0;
      const p = audioEl.play();
      if (p) {
        void p.catch(() => {
          // Si estaba bloqueado, Web Audio intentará o se activará con el próximo toque
        });
      }
    }
  } catch {
    // Ignorar
  }

  // Canal 2: Síntesis Web Audio API potente (doble oscilador para máxima claridad)
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.98, now);
    masterGain.connect(ctx.destination);

    const tones = [
      { freq: 987.77, start: 0.0, duration: 0.22 }, // B5
      { freq: 1318.51, start: 0.24, duration: 0.24 }, // E6
      { freq: 987.77, start: 0.52, duration: 0.22 }, // B5
      { freq: 1567.98, start: 0.76, duration: 0.34 }, // G6
    ];

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);

      noteGain.gain.setValueAtTime(0.001, now + tone.start);
      noteGain.gain.exponentialRampToValueAtTime(0.85, now + tone.start + 0.02);
      noteGain.gain.exponentialRampToValueAtTime(
        0.001,
        now + tone.start + tone.duration
      );

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.duration + 0.02);
    }
  } catch {
    // El audio no pudo reproducirse hasta que el usuario interactúe con la página
  }
}

export function startLoudDriverAlert(): void {
  if (isAlertActive) {
    playLoudRingBurst();
    return;
  }
  isAlertActive = true;
  playLoudRingBurst();
  alertIntervalId = window.setInterval(() => {
    if (!isAlertActive) return;
    playLoudRingBurst();
  }, 1500);
}

export function stopLoudDriverAlert(): void {
  isAlertActive = false;
  if (alertIntervalId !== null) {
    window.clearInterval(alertIntervalId);
    alertIntervalId = null;
  }
  try {
    if (sharedRingAudio) {
      sharedRingAudio.pause();
      sharedRingAudio.currentTime = 0;
    }
  } catch {
    // Ignorar
  }
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(0);
    }
  } catch {
    // Ignorar
  }
}

export async function playTestDriverAlert(): Promise<void> {
  await unlockDriverAudio();
  playLoudRingBurst();
}

export async function requestBrowserNotificationsPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'default') {
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }
  return Notification.permission;
}

/**
 * Reproduce un aviso sonoro suave, vibración corta y notificación del navegador cuando llega un mensaje de chat
 */
export function playChatNotificationChime(
  senderName?: string,
  messagePreview?: string
): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([120, 70, 120]);
    }
  } catch {
    // Ignorar si no hay soporte de vibración
  }

  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (ctx.state === 'running') {
        const now = ctx.currentTime;
        const notes = [
          { freq: 880, start: 0, duration: 0.14 },
          { freq: 1174.66, start: 0.14, duration: 0.2 },
        ];
        for (const n of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(n.freq, now + n.start);
          gain.gain.setValueAtTime(0.001, now + n.start);
          gain.gain.exponentialRampToValueAtTime(0.32, now + n.start + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.duration);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + n.start);
          osc.stop(now + n.start + n.duration + 0.02);
        }
      }
    }
  } catch {
    // Ignorar si el audio todavía no está desbloqueado
  }

  try {
    if (
      typeof window !== 'undefined' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      document.hidden &&
      senderName
    ) {
      new Notification(`Remis San Roque · ${senderName}`, {
        body: messagePreview || 'Nuevo mensaje en el viaje',
        tag: 'remis-san-roque-chat',
      });
    }
  } catch {
    // Ignorar en entornos sin Notification API
  }
}

