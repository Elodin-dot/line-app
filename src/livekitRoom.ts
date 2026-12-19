import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { ConnectionQuality, Room, RoomEvent } from 'livekit-client';

import type { AudioRoom, RoomHandlers } from './line';

/**
 * One LiveKit room, plus the native audio session that goes with it.
 * The earpiece is the default output (like a normal call). Bluetooth and wired
 * headsets are picked automatically when connected.
 */
export class LiveKitAudioRoom implements AudioRoom {
  private room: Room | null = null;
  private sessionStarted = false;

  async connect(url: string, token: string, handlers: RoomHandlers): Promise<void> {
    await AudioSession.configureAudio({
      android: {
        preferredOutputList: ['bluetooth', 'headset', 'earpiece', 'speaker'],
        audioTypeOptions: AndroidAudioTypePresets.communication,
      },
    });
    await AudioSession.startAudioSession();
    this.sessionStarted = true;

    // Echo cancellation, noise suppression and automatic gain are what stop a caller hearing their own
    // voice come back. They are on by default; they are spelled out here so they stay on.
    const room = new Room({
      adaptiveStream: false,
      dynacast: false,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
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

  peerCount(): number {
    return this.room ? this.room.remoteParticipants.size : 0;
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    if (!this.room) throw new Error('Not connected');
    await this.room.localParticipant.setMicrophoneEnabled(enabled);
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
