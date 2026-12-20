import { ScrollView, Share, Text, View } from 'react-native';

import { inviteLink } from '../invite';
import type { LineController, LineState } from '../line';
import { QrCode } from '../QrCode';
import { colors, type } from '../theme';
import { Button, PageHeader } from '../ui';

/** Your personal code: friends scan it with their phone camera and Line asks them to add you. */
export function MyCodeScreen({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  const me = s.me || '';
  const link = inviteLink(s.server, me);

  const share = async () => {
    try {
      await Share.share({ message: `Add me on Line: ${link}` });
    } catch {
      controller.showNotice('Could not open the share menu.');
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: 40 }}>
      <PageHeader title="My code" onBack={onBack} backLabel="Add people" />
      <View style={{ alignItems: 'center', marginTop: 8 }}>
        <View style={{ padding: 6, borderRadius: 14, backgroundColor: '#F3EBD9' }}>
          <QrCode value={link} size={270} />
        </View>
        <Text style={[type.callName, { fontSize: 30, marginTop: 22 }]} numberOfLines={1}>
          {me}
        </Text>
        <Text style={[type.small, { textAlign: 'center', marginTop: 8, maxWidth: 300 }]}>
          Ask a friend to point their phone camera at this code. Line opens and asks them to add you.
        </Text>
        <Text style={[type.caption, { color: colors.muted, marginTop: 14 }]} selectable>
          {link}
        </Text>
      </View>
      <View style={{ marginTop: 26 }}>
        <Button label="Share my link" onPress={() => void share()} />
      </View>
    </ScrollView>
  );
}
