import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';

import { inviteLink } from '../invite';
import type { HistoryEntry, LineController, LineState, SearchResult } from '../line';
import { TIP_KEY } from '../storage';
import { colors, fonts, type } from '../theme';
import { Banner, Button, Field, formatTime, Header, layout, LinkButton, Monogram, Notice, SignalBar, TabBar } from '../ui';
import { MyCodeScreen } from './MyCodeScreen';
import { SettingsScreen } from './SettingsScreen';

type Tab = 'contacts' | 'recent' | 'add' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'contacts', label: 'Contacts' },
  { key: 'recent', label: 'Recent' },
  { key: 'add', label: 'Add' },
  { key: 'settings', label: 'Settings' },
];

function whenText(at: number) {
  const d = new Date(at);
  const hhmm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return hhmm;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${hhmm}`;
}

function historyLabel(h: HistoryEntry): { text: string; bad: boolean } {
  if (h.outcome === 'answered') {
    return { text: `${h.direction === 'in' ? 'Incoming' : 'Outgoing'}, ${formatTime(h.duration)}`, bad: false };
  }
  if (h.outcome === 'declined') return { text: 'Declined', bad: false };
  if (h.direction === 'in') return { text: 'Missed', bad: true };
  return { text: h.outcome === 'cancelled' ? 'Cancelled' : 'No answer', bad: false };
}

/** A list row with a thin divider that starts after the avatar. */
function ListRow({
  children,
  onPress,
  onLongPress,
  dim = false,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  dim?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [{ opacity: dim ? 0.6 : 1 }, pressed && { backgroundColor: colors.surface }]}>
      <View style={[layout.row, { paddingHorizontal: 22 }]}>{children}</View>
      <View style={{ height: 1, backgroundColor: colors.hairline, marginLeft: 82, opacity: 0.8 }} />
    </Pressable>
  );
}

function confirmBlock(name: string, onBlock: () => void) {
  Alert.alert(`Block ${name}?`, 'They will not be able to ring you, and you will not see each other online.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Block', style: 'destructive', onPress: onBlock },
  ]);
}

/* ---------- Contacts ---------- */
function ContactsTab({ controller, s, goto }: { controller: LineController; s: LineState; goto: (t: Tab) => void }) {
  const onlineSet = useMemo(() => new Set(s.online), [s.online]);
  const reachableSet = useMemo(() => new Set(s.reachable), [s.reachable]);
  const [tip, setTip] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(TIP_KEY)
      .then((v) => setTip(v !== '1'))
      .catch(() => setTip(true));
  }, []);
  const hideTip = () => {
    setTip(false);
    AsyncStorage.setItem(TIP_KEY, '1').catch(() => {});
  };

  const menu = (name: string) =>
    Alert.alert(name, 'Remove them from your contacts, or block them so they cannot ring you.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', onPress: () => void controller.removeContact(name) },
      { text: 'Block', style: 'destructive', onPress: () => void controller.blockUser(name) },
    ]);

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <View style={{ paddingHorizontal: 22 }}>
        <Notice text={s.notice} />
      </View>

      {tip ? (
        <View style={{ marginHorizontal: 22, marginBottom: 18, padding: 16, backgroundColor: colors.surface, borderLeftWidth: 2, borderLeftColor: colors.brass, gap: 10 }}>
          <Text style={[type.body, { fontFamily: fonts.semibold }]}>Make calls ring when Line is closed</Text>
          <Text style={type.small}>
            Some phones stop apps that run in the background. Allow Line to run in the background, and set
            battery use to Unrestricted. Do not force-stop Line from the recent apps list.
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 4 }}>
            <Button label="Open phone settings" kind="quiet" style={{ height: 44, paddingHorizontal: 18 }} onPress={() => void Linking.openSettings()} />
            <LinkButton label="Hide this" color={colors.muted} onPress={hideTip} />
          </View>
        </View>
      ) : null}

      {s.contacts.length === 0 ? (
        <View style={{ paddingHorizontal: 22, paddingTop: 36, gap: 8 }}>
          <Text style={type.title}>No contacts yet</Text>
          <Text style={[type.body, { color: colors.muted, marginBottom: 14 }]}>
            Search for a friend by username and add them. Then you can call them from here.
          </Text>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label="Find people" onPress={() => goto('add')} />
          </View>
        </View>
      ) : null}

      {s.contacts.map((name) => {
        const online = onlineSet.has(name);
        const callable = online || reachableSet.has(name);
        return (
          <ListRow key={name} dim={!callable} onPress={() => controller.invite(name)} onLongPress={() => menu(name)}>
            <Monogram name={name} online={online} />
            <Text style={[type.name, { flex: 1 }]} numberOfLines={1}>
              {name}
            </Text>
            {callable ? (
              <View style={{ borderWidth: 1, borderColor: colors.brass, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.brass }}>Call</Text>
              </View>
            ) : (
              <Text style={type.small}>Offline</Text>
            )}
          </ListRow>
        );
      })}
      {s.contacts.length > 0 ? <Text style={[type.caption, { paddingHorizontal: 22, marginTop: 14 }]}>Hold a name to remove or block it.</Text> : null}
    </ScrollView>
  );
}

/* ---------- Recent ---------- */
function RecentTab({ controller, s }: { controller: LineController; s: LineState }) {
  useEffect(() => {
    void controller.loadHistory();
  }, [controller]);
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <View style={{ paddingHorizontal: 22 }}>
        <Notice text={s.notice} />
      </View>
      {s.history.length === 0 ? (
        <View style={{ paddingHorizontal: 22, paddingTop: 36, gap: 8 }}>
          <Text style={type.title}>No calls yet</Text>
          <Text style={[type.body, { color: colors.muted }]}>Calls you make and receive will show up here.</Text>
        </View>
      ) : null}
      {s.history.map((h) => {
        const label = historyLabel(h);
        return (
          <ListRow key={h.id} onPress={() => controller.invite(h.peer)} onLongPress={() => confirmBlock(h.peer, () => void controller.blockUser(h.peer))}>
            <Monogram name={h.peer} />
            <View style={{ flex: 1 }}>
              <Text style={type.name} numberOfLines={1}>
                {h.peer}
              </Text>
              <Text style={[type.small, label.bad && { color: colors.garnetText }]}>{label.text}</Text>
            </View>
            <Text style={type.caption}>{whenText(h.at)}</Text>
          </ListRow>
        );
      })}
      {s.history.length > 0 ? <Text style={[type.caption, { paddingHorizontal: 22, marginTop: 14 }]}>Tap to call back. Hold a name to block it.</Text> : null}
    </ScrollView>
  );
}

/* ---------- Add ---------- */
function AddTab({ controller, s, onShowCode }: { controller: LineController; s: LineState; onShowCode: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let stale = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const found = await controller.searchUsers(q);
      if (stale) return;
      setResults(found);
      setSearching(false);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [controller, query]);

  const add = async (name: string) => {
    if (await controller.addContact(name)) {
      setResults((list) => list.map((r) => (r.username === name ? { ...r, added: true } : r)));
    }
  };

  const shareLink = async () => {
    try {
      await Share.share({ message: `Add me on Line: ${inviteLink(s.server, s.me || '')}` });
    } catch {
      controller.showNotice('Could not open the share menu.');
    }
  };

  const q = query.trim();
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
      <View style={{ paddingHorizontal: 22 }}>
        <Notice text={s.notice} />
        <View style={{ borderWidth: 1, borderColor: colors.hairline, borderRadius: 14, padding: 16, marginBottom: 22 }}>
          <Text style={type.name}>Let friends add you</Text>
          <Text style={[type.small, { marginTop: 4, marginBottom: 14 }]}>Show your code for a friend to scan, or send them your link.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button label="My code" kind="quiet" onPress={onShowCode} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Share link" kind="quiet" onPress={() => void shareLink()} />
            </View>
          </View>
        </View>
        <Field label="Find someone by username" value={query} onChangeText={setQuery} placeholder="Start typing a username" />
      </View>
      {searching ? <ActivityIndicator color={colors.brass} style={{ marginTop: 8 }} /> : null}
      {!searching && q.length >= 2 && results.length === 0 ? (
        <Text style={[type.body, { color: colors.muted, paddingHorizontal: 22 }]}>No one found with that name.</Text>
      ) : null}
      {q.length < 2 ? <Text style={[type.small, { paddingHorizontal: 22 }]}>Type at least 2 letters of their username.</Text> : null}
      {results.map((r) => (
        <ListRow key={r.username}>
          <Monogram name={r.username} />
          <Text style={[type.name, { flex: 1 }]} numberOfLines={1}>
            {r.username}
          </Text>
          {r.blocked ? (
            <LinkButton label="Blocked. Unblock" color={colors.garnetText} onPress={() => void controller.unblockUser(r.username)} />
          ) : r.added ? (
            <Text style={[type.small, { color: colors.online }]}>Added</Text>
          ) : (
            <LinkButton label="Add" onPress={() => void add(r.username)} />
          )}
        </ListRow>
      ))}
    </ScrollView>
  );
}

/* ---------- The tabs ---------- */
export function MainScreen({
  controller,
  s,
  onSignOut,
}: {
  controller: LineController;
  s: LineState;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<Tab>('contacts');
  const [showCode, setShowCode] = useState(false);
  const titles: Record<Tab, string> = { contacts: 'Contacts', recent: 'Recent', add: 'Add people', settings: 'Settings' };

  useEffect(() => {
    if (!showCode) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowCode(false);
      return true;
    });
    return () => sub.remove();
  }, [showCode]);

  if (showCode) return <MyCodeScreen controller={controller} s={s} onBack={() => setShowCode(false)} />;

  return (
    <View style={{ flex: 1 }}>
      {tab !== 'settings' ? (
        <Header title={titles[tab]} right={<SignalBar signal={s.signal} showPing={s.settings.showPing} />} />
      ) : null}
      <Banner text={s.banner} />
      <View style={{ flex: 1 }}>
        {tab === 'contacts' ? <ContactsTab controller={controller} s={s} goto={setTab} /> : null}
        {tab === 'recent' ? <RecentTab controller={controller} s={s} /> : null}
        {tab === 'add' ? <AddTab controller={controller} s={s} onShowCode={() => setShowCode(true)} /> : null}
        {tab === 'settings' ? <SettingsScreen controller={controller} s={s} onSignOut={onSignOut} /> : null}
      </View>
      <TabBar tabs={TABS} active={tab} onChange={setTab} />
    </View>
  );
}
