import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import type { LineController, LineState } from '../line';
import { colors, type } from '../theme';
import { Button, Monogram } from '../ui';

/**
 * "Add Amaka?" card shown after someone opens an invite link or scans a code.
 * It never adds anyone without a tap.
 */
export function InviteSheet({
  controller,
  s,
  name,
  onClose,
}: {
  controller: LineController;
  s: LineState;
  name: string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const lower = name.toLowerCase();
  const own = lower === (s.me || '').toLowerCase();
  const already = s.contacts.some((c) => c.toLowerCase() === lower);

  const add = async () => {
    setBusy(true);
    setError('');
    const ok = await controller.addContact(name);
    setBusy(false);
    if (ok) setDone(true);
    else setError(controller.getState().notice || 'Could not add that person.');
  };

  let title = `Add ${name}?`;
  let text = `${name} will appear in your contacts, and you can call each other.`;
  if (own) {
    title = 'This is your own code';
    text = 'Show it to a friend so they can add you.';
  } else if (already || done) {
    title = done ? `${name} is added` : `${name} is already in your contacts`;
    text = 'You can call them from the Contacts tab.';
  }
  const finished = own || already || done;

  return (
    <View
      style={{
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: 14,
        backgroundColor: colors.surface,
        borderColor: colors.brass,
        borderWidth: 1,
        borderRadius: 18,
        padding: 20,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Monogram name={name} size={48} />
        <View style={{ flex: 1 }}>
          <Text style={type.name} numberOfLines={2}>
            {title}
          </Text>
          <Text style={[type.small, { marginTop: 2 }]}>{text}</Text>
        </View>
      </View>
      {error ? <Text style={[type.small, { color: colors.garnetText, marginTop: 12 }]}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
        {finished ? (
          <View style={{ flex: 1 }}>
            <Button label="Done" onPress={onClose} />
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button label="Not now" kind="quiet" onPress={onClose} disabled={busy} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={busy ? 'Adding' : 'Add'} onPress={() => void add()} disabled={busy} />
            </View>
          </>
        )}
      </View>
      {busy ? <ActivityIndicator color={colors.brass} style={{ position: 'absolute', top: 14, right: 14 }} /> : null}
    </View>
  );
}
