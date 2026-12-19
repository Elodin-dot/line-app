import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import type { LineController, LineState } from '../line';
import { colors, type } from '../theme';
import { formatTime, Monogram, RoundButton, SignalBar } from '../ui';

export function IncomingScreen({ controller, s }: { controller: LineController; s: LineState }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', paddingTop: 96, paddingHorizontal: 24 }}>
      <Text style={type.small}>Incoming call</Text>
      <View style={{ marginTop: 44, marginBottom: 36 }}>
        <Monogram name={s.peer ?? '?'} size={132} ringing />
      </View>
      <Text style={type.callName} numberOfLines={1}>
        {s.peer}
      </Text>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', gap: 72, marginBottom: 64 }}>
        <View style={{ alignItems: 'center' }}>
          <RoundButton label="Decline" size={84} fill={colors.garnet} onPress={() => controller.decline()} />
        </View>
        <View style={{ alignItems: 'center' }}>
          <RoundButton label="Accept" size={84} fill={colors.go} onPress={() => controller.accept()} />
        </View>
      </View>
    </View>
  );
}

export function CallScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!s.connectedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [s.connectedAt]);

  const connected = s.phase === 'connected';
  const status = s.phase === 'ringing-out' ? 'Calling…' : s.phase === 'connecting' ? 'Connecting…' : '';
  const seconds = s.connectedAt ? Math.max(0, Math.floor((now - s.connectedAt) / 1000)) : 0;

  return (
    <View style={{ flex: 1, alignItems: 'center', paddingTop: 28, paddingHorizontal: 24 }}>
      <SignalBar signal={s.signal} showPing={s.settings.showPing} />
      {s.banner && s.phase !== 'ringing-out' ? (
        <Text style={[type.small, { color: colors.warn, marginTop: 10 }]}>{s.banner}</Text>
      ) : null}

      <View style={{ marginTop: 56, marginBottom: 32 }}>
        <Monogram name={s.peer ?? '?'} size={132} ringing={s.phase === 'ringing-out'} />
      </View>
      <Text style={type.callName} numberOfLines={1}>
        {s.peer}
      </Text>
      <View style={{ height: 44, justifyContent: 'center' }}>
        {connected ? <Text style={type.timer}>{formatTime(seconds)}</Text> : <Text style={type.small}>{status}</Text>}
      </View>
      {s.callError ? <Text style={[type.body, { color: colors.garnetText, marginTop: 8, textAlign: 'center' }]}>{s.callError}</Text> : null}

      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 28, marginBottom: 60 }}>
        {connected ? (
          <RoundButton
            label={s.muted ? 'Unmute' : 'Mute'}
            fill={s.muted ? colors.brass : colors.surface}
            ink={s.muted ? colors.onBrass : colors.text}
            outlined={!s.muted}
            onPress={() => controller.toggleMute()}
          />
        ) : null}
        <RoundButton
          label={s.phase === 'ringing-out' ? 'Cancel' : 'End'}
          size={connected ? 84 : 92}
          fill={colors.garnet}
          disabled={!s.canEnd}
          onPress={() => controller.end()}
        />
        {connected ? (
          <RoundButton
            label="Speaker"
            fill={s.speaker ? colors.brass : colors.surface}
            ink={s.speaker ? colors.onBrass : colors.text}
            outlined={!s.speaker}
            onPress={() => controller.toggleSpeaker()}
          />
        ) : null}
      </View>
    </View>
  );
}
