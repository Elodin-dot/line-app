/**
 * The signal-strength bar: turns what we can measure into 0 to 4 bars.
 *
 * Idle, it comes from the time a small message takes to reach the server and come back.
 * In a call, it comes from LiveKit's own judgement of the audio connection (it looks at
 * packet loss and delay), which is what the person actually hears.
 */
export type SignalLevel = 0 | 1 | 2 | 3 | 4;
export type CallQuality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

export interface Signal {
  level: SignalLevel;
  label: string;
  /** Round-trip time to the server in milliseconds, when known. */
  rttMs: number | null;
  /** What the bars are based on. */
  source: 'none' | 'network' | 'call';
}

export const LABELS: Record<SignalLevel, string> = {
  0: 'No connection',
  1: 'Weak',
  2: 'Fair',
  3: 'Good',
  4: 'Excellent',
};

export const NO_SIGNAL: Signal = { level: 0, label: LABELS[0], rttMs: null, source: 'none' };

export function levelFromRtt(rttMs: number): SignalLevel {
  if (rttMs < 150) return 4;
  if (rttMs < 300) return 3;
  if (rttMs < 600) return 2;
  return 1;
}

export function levelFromQuality(q: CallQuality): SignalLevel | null {
  switch (q) {
    case 'excellent':
      return 4;
    case 'good':
      return 3;
    case 'poor':
      return 2;
    case 'lost':
      return 0;
    default:
      return null;
  }
}

export function computeSignal(input: {
  /** Is the connection to the server up? */
  connected: boolean;
  /** Latest round-trip time, or null if none yet. */
  rttMs: number | null;
  /** The last check got no answer. */
  pingFailed: boolean;
  /** In a call, LiveKit's rating of the audio connection (null when not in a call). */
  quality: CallQuality | null;
}): Signal {
  const rtt = input.rttMs === null ? null : Math.round(input.rttMs);
  const make = (level: SignalLevel, source: Signal['source']): Signal => ({
    level,
    label: LABELS[level],
    rttMs: rtt,
    source,
  });

  // In a call the audio connection is what matters, even if the server link is reconnecting.
  const callLevel = input.quality ? levelFromQuality(input.quality) : null;
  if (callLevel !== null) return make(callLevel, 'call');

  if (!input.connected) return { ...NO_SIGNAL, rttMs: null };
  if (input.pingFailed) return make(1, 'network');
  if (rtt === null) return make(2, 'network'); // connected, first measurement still on its way
  return make(levelFromRtt(rtt), 'network');
}
