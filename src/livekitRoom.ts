import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { ConnectionQuality, LocalAudioTrack, Room, RoomEvent, Track } from 'livekit-client';
import { NativeModules } from 'react-native';

import type { AudioRoom, RoomHandlers } from './line';

const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Krisp (LiveKit's studio-grade noise filter) is a native module; it only exists in builds that include it. */
function krispAvailable(): boolean {
  return !!(NativeModules as any).LKKrispNoiseFilterModule;
}

/**
 * One LiveKit room, plus the native audio session that goes with it.
 *
 * Joining the room and starting the audio are separate steps. A call joins the room while it is still
 * ringing (no microphone, no audio session, so the ringtone is left alone), and answering only has to
 * call startAudio() and turn the microphone on.
 *
 * The earpiece is the default output (like a normal call). Bluetooth and wired headsets are picked
 * automatically when connected.
 */
export class LiveKitAudioRoom implements AudioRoom {
  private room: Room | null = null;
  private sessionStarted = false;
  private audioReady: Promise<void> | null = null;
  private readonly useKrisp: boolean;
  private krispChecked = false;

  constructor(options?: { noiseCancel?: boolean }) {
    this.useKrisp = !!options?.noiseCancel && krispAvailable();
  }

  async connect(url: string, token: string, handlers: RoomHandlers): Promise<void> {
    // Echo cancellation and automatic gain stay on. Noise suppression is the phone's basic filter, unless
    // Krisp is doing that job (two filters in a row make a voice sound thin).
    const room = new Room({
      adaptiveStream: false,
      dynacast: false,
      audioCaptureDefaults: { ...AUDIO_CONSTRAINTS, noiseSuppression: !this.useKrisp },
    });
    this.room = room;
    room.on(RoomEvent.ParticipantConnected, () => handlers.onPeerJoined());
    room.on(RoomEvent.ParticipantDisconnected, () => handlers.onPeerLeft());
    room.on(RoomEvent.Disconnected, () => handlers.onDisconnected());
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      if (!participant.isLocal || !handlers.onQuality) return;
      handlers.onQuality(
        quality === ConnectionQuality.Excellent
          ? 'excellent'
          : quality === ConnectionQuality.Good
            ? 'good'
            : quality === ConnectionQuality.Poor
              ? 'poor'
              : quality === ConnectionQuality.Lost
                ? 'lost'
                : 'unknown'
      );
    });

    await room.connect(url, token);
  }

  /** Puts the phone in call mode (earpiece, headset routing). Safe to call more than once. */
  startAudio(): Promise<void> {
    if (!this.audioReady) {
      this.audioReady = (async () => {
        await AudioSession.configureAudio({
          android: {
            preferredOutputList: ['bluetooth', 'headset', 'earpiece', 'speaker'],
            audioTypeOptions: AndroidAudioTypePresets.communication,
          },
        });
        await AudioSession.startAudioSession();
        this.sessionStarted = true;
      })().catch((err) => {
        this.audioReady = null;
        throw err;
      });
    }
    return this.audioReady;
  }

  peerCount(): number {
    return this.room ? this.room.remoteParticipants.size : 0;
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room) throw new Error('Not connected');
    await room.localParticipant.setMicrophoneEnabled(enabled);
    if (enabled && this.useKrisp && !this.krispChecked) {
      this.krispChecked = true;
      await this.attachKrisp(room);
    }
  }

  /**
   * Puts the Krisp filter on the microphone. If it cannot start, the phone's basic noise filter is
   * switched back on, so the voice is never left unfiltered.
   */
  private async attachKrisp(room: Room): Promise<void> {
    try {
      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (!(track instanceof LocalAudioTrack)) throw new Error('no microphone track');
      const { KrispNoiseFilter } = require('@livekit/react-native-krisp-noise-filter');
      await track.setProcessor(KrispNoiseFilter());
    } catch {
      try {
        const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
        if (track instanceof LocalAudioTrack) await track.restartTrack({ ...AUDIO_CONSTRAINTS });
      } catch {
        // keep going: the call still works
      }
    }
  }

  async setSpeaker(on: boolean): Promise<void> {
    if (!this.sessionStarted) throw new Error('Audio session is not running');
    await AudioSession.selectAudioOutput(on ? 'speaker' : 'earpiece');
  }

  async disconnect(): Promise<void> {
    const room = this.room;
    this.room = null;
    try {
      if (room) await room.disconnect();
    } finally {
      const started = this.audioReady;
      this.audioReady = null;
      if (started) {
        try {
          await started;
        } catch {
          // never started
        }
      }
      if (this.sessionStarted) {
        this.sessionStarted = false;
        try {
          await AudioSession.stopAudioSession();
        } catch {
          // already stopped
        }
      }
    }
  }
}
