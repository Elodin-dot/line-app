import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform as RNPlatform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { type HistoryEntry, LineController, type LineState, type SearchResult, type Signal } from './src/line';
import { nativePlatform } from './src/platform';

const DEFAULT_SERVER: string =
  (Constants.expoConfig?.extra as { defaultServer?: string } | undefined)?.defaultServer ??
  'https://line-wsrd.onrender.com';
const SERVER_KEY = 'line.server';
const SESSION_KEY = 'line.session';
const OLD_KEYS = ['line.name', 'line.passcode']; // from the version that had a shared passcode
const TIP_KEY = 'line.tipDismissed';

// Saved sign-in, so the app can open straight onto a ringing call.
async function saveSession(username: string, token: string) {
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ username, token }));
  } catch {
    // not saved: the person signs in again next time
  }
}
async function clearSession() {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    for (const k of OLD_KEYS) await SecureStore.deleteItemAsync(k);
  } catch {
    // ignore
  }
}
async function loadSession(): Promise<{ username: string; token: string } | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return typeof v.username === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}

const colors = {
  bg: '#0e1116',
  card: '#171c24',
  line: '#242b36',
  text: '#f2f5f9',
  muted: '#8b95a5',
  green: '#2ecc71',
  red: '#e5484d',
  accent: '#3b82f6',
};

function useLine(controller: LineController): LineState {
  return useSyncExternalStore(controller.subscribe, controller.getState);
}

function formatTime(totalSeconds: number) {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function Avatar({ name, size = 44, ringing = false }: { name: string; size?: number; ringing?: boolean }) {
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        ringing && { borderColor: colors.green, borderWidth: 3 },
      ]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.42 }]}>{name[0]?.toUpperCase()}</Text>
    </View>
  );
}

function Button({
  label,
  onPress,
  color = colors.accent,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: color, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 },
      ]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Sign in / create account ---------- */
function AuthScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [server, setServer] = useState(s.server);
  const [showServer, setShowServer] = useState(false);

  const retry = useCallback(async () => {
    const ok = await controller.loadConfig(server);
    if (ok) await AsyncStorage.setItem(SERVER_KEY, controller.getState().server).catch(() => {});
  }, [controller, server]);

  const submit = async () => {
    const done = await controller.signIn(mode, username, password, invite);
    if (done) await saveSession(done.username, done.token);
  };

  const signup = mode === 'signup';
  return (
    <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Line</Text>
      <Text style={styles.sub}>{signup ? 'Create your account' : 'Sign in'}</Text>

      {!s.configLoaded && !s.configError ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.text} />
          <Text style={[styles.sub, { marginTop: 12 }]}>Reaching the server…</Text>
        </View>
      ) : null}

      {s.configError ? (
        <View style={styles.card}>
          <Text style={styles.error}>{s.configError}</Text>
          <Button label="Try again" onPress={retry} />
        </View>
      ) : null}

      {s.configLoaded ? (
        <>
          <TextInput
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            placeholder="Username"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder={signup ? 'Password (at least 8 characters)' : 'Password'}
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          {signup && s.inviteRequired ? (
            <TextInput
              style={styles.input}
              value={invite}
              onChangeText={setInvite}
              placeholder="Invite code"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}
          {s.loginError ? <Text style={styles.error}>{s.loginError}</Text> : null}
          <Button
            label={s.busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
            disabled={s.busy}
            onPress={submit}
          />
          <Pressable onPress={() => setMode(signup ? 'login' : 'signup')} style={{ marginTop: 18 }}>
            <Text style={styles.link}>
              {signup ? 'I already have an account' : 'New here? Create an account'}
            </Text>
          </Pressable>
        </>
      ) : null}

      <Pressable onPress={() => setShowServer((v) => !v)} style={{ marginTop: 28 }}>
        <Text style={styles.link}>{showServer ? 'Hide server address' : 'Server address'}</Text>
      </Pressable>
      {showServer ? (
        <View style={styles.card}>
          <TextInput
            style={styles.input}
            value={server}
            onChangeText={setServer}
            placeholder="https://your-server.example.com"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Button label="Save and reconnect" onPress={retry} />
        </View>
      ) : null}
    </ScrollView>
  );
}

/* ---------- Signal strength ---------- */
function SignalBar({ signal }: { signal: Signal }) {
  const color = signal.level >= 3 ? colors.green : signal.level === 2 ? '#f0b429' : colors.red;
  const ms = signal.rttMs !== null && signal.level > 0 ? ` · ${signal.rttMs} ms` : '';
  return (
    <View style={styles.signalRow} accessibilityLabel={`Signal strength: ${signal.label}`}>
      <View style={styles.signalBars}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[styles.signalBar, { height: 5 + i * 4, backgroundColor: i <= signal.level ? color : colors.line }]}
          />
        ))}
      </View>
      <Text style={styles.signalText}>
        {signal.label}
        {ms}
      </Text>
    </View>
  );
}

/* ---------- Home: contacts, add, history ---------- */
function whenText(at: number) {
  const d = new Date(at);
  const hhmm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return hhmm;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${hhmm}`;
}

function historyLabel(h: HistoryEntry): { text: string; bad: boolean } {
  const talk = formatTime(h.duration);
  if (h.outcome === 'answered') return { text: `${h.direction === 'in' ? 'Incoming' : 'Outgoing'} · ${talk}`, bad: false };
  if (h.outcome === 'declined') return { text: 'Declined', bad: false };
  if (h.direction === 'in') return { text: 'Missed', bad: true };
  return { text: h.outcome === 'cancelled' ? 'Cancelled' : 'No answer', bad: false };
}

function BackBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.headerRow}>
      <Pressable onPress={onBack}>
        <Text style={styles.link}>‹ Back</Text>
      </Pressable>
      <Text style={styles.rowText}>{title}</Text>
      <View style={{ width: 48 }} />
    </View>
  );
}

function AddContactView({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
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

  return (
    <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <BackBar title="Add contact" onBack={onBack} />
      {s.notice ? <Text style={styles.notice}>{s.notice}</Text> : null}
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Search by username"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
      />
      {searching ? <ActivityIndicator color={colors.text} /> : null}
      {!searching && query.trim().length >= 2 && results.length === 0 ? (
        <Text style={styles.sub}>No one found with that name.</Text>
      ) : null}
      {query.trim().length < 2 ? <Text style={styles.sub}>Type at least 2 letters of their username.</Text> : null}
      {results.map((r) => (
        <View key={r.username} style={styles.row}>
          <Avatar name={r.username} />
          <Text style={[styles.rowText, { flex: 1 }]}>{r.username}</Text>
          {r.blocked ? (
            <Pressable onPress={() => void controller.unblockUser(r.username)}>
              <Text style={[styles.tag, { color: '#ff8a8e' }]}>Blocked · Unblock</Text>
            </Pressable>
          ) : r.added ? (
            <Text style={[styles.tag, { color: colors.green }]}>Added</Text>
          ) : (
            <Pressable onPress={() => add(r.username)}>
              <Text style={styles.link}>Add</Text>
            </Pressable>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

function HistoryView({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  useEffect(() => {
    void controller.loadHistory();
  }, [controller]);
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackBar title="Recent calls" onBack={onBack} />
      {s.notice ? <Text style={styles.notice}>{s.notice}</Text> : null}
      {s.history.length === 0 ? <Text style={styles.sub}>No calls yet.</Text> : null}
      {s.history.length > 0 ? <Text style={styles.hint}>Tap to call back. Hold a name to block it.</Text> : null}
      {s.history.map((h) => {
        const label = historyLabel(h);
        return (
          <Pressable
            key={h.id}
            style={styles.row}
            onPress={() => controller.invite(h.peer)}
            onLongPress={() =>
              Alert.alert(`Block ${h.peer}?`, 'They will not be able to ring you, and you will not see each other online.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Block', style: 'destructive', onPress: () => void controller.blockUser(h.peer) },
              ])
            }>
            <Avatar name={h.peer} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowText}>{h.peer}</Text>
              <Text style={[styles.tag, label.bad && { color: '#ff8a8e' }]}>{label.text}</Text>
            </View>
            <Text style={styles.tag}>{whenText(h.at)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function BlockedView({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackBar title="Blocked" onBack={onBack} />
      {s.notice ? <Text style={styles.notice}>{s.notice}</Text> : null}
      {s.blocked.length === 0 ? <Text style={styles.sub}>You have not blocked anyone.</Text> : null}
      {s.blocked.map((name) => (
        <View key={name} style={styles.row}>
          <Avatar name={name} />
          <Text style={[styles.rowText, { flex: 1 }]}>{name}</Text>
          <Pressable onPress={() => void controller.unblockUser(name)}>
            <Text style={styles.link}>Unblock</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

function ContactsScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [view, setView] = useState<'contacts' | 'add' | 'history' | 'blocked'>('contacts');
  const onlineSet = useMemo(() => new Set(s.online), [s.online]);
  const reachableSet = useMemo(() => new Set(s.reachable), [s.reachable]);
  const [tip, setTip] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(TIP_KEY)
      .then((v) => setTip(v !== '1'))
      .catch(() => setTip(true));
  }, []);
  const dismissTip = () => {
    setTip(false);
    AsyncStorage.setItem(TIP_KEY, '1').catch(() => {});
  };

  const contactMenu = (name: string) =>
    Alert.alert(name, 'Remove them from your contacts, or block them so they cannot ring you.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', onPress: () => void controller.removeContact(name) },
      { text: 'Block', style: 'destructive', onPress: () => void controller.blockUser(name) },
    ]);

  let body;
  if (view === 'add') body = <AddContactView controller={controller} s={s} onBack={() => setView('contacts')} />;
  else if (view === 'history') body = <HistoryView controller={controller} s={s} onBack={() => setView('contacts')} />;
  else if (view === 'blocked') body = <BlockedView controller={controller} s={s} onBack={() => setView('contacts')} />;
  else
    body = (
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.sub}>Signed in as</Text>
            <Text style={styles.rowText}>{s.me}</Text>
          </View>
          <Pressable
            onPress={() => {
              void clearSession();
              controller.logout('');
            }}>
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </View>

        <SignalBar signal={s.signal} />

        <View style={styles.actions2}>
          <Button label="Add contact" onPress={() => setView('add')} />
          <Button label="Recent calls" color={colors.card} onPress={() => setView('history')} />
        </View>

        {s.notice ? <Text style={styles.notice}>{s.notice}</Text> : null}

        {s.contacts.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.rowText}>No contacts yet</Text>
            <Text style={styles.sub}>
              Tap Add contact and search for a friend's username. Once you add them, you can call them from here.
            </Text>
          </View>
        ) : null}

        {s.contacts.map((name) => {
          const online = onlineSet.has(name);
          const callable = online || reachableSet.has(name);
          return (
            <Pressable
              key={name}
              style={[styles.row, !callable && { opacity: 0.55 }]}
              onPress={() => controller.invite(name)}
              onLongPress={() => contactMenu(name)}>
              <View>
                <Avatar name={name} />
                <View style={[styles.dot, { backgroundColor: online ? colors.green : colors.muted }]} />
              </View>
              <Text style={[styles.rowText, { flex: 1 }]}>{name}</Text>
              <Text style={[styles.tag, callable && { color: colors.green }]}>{callable ? 'Call' : 'Offline'}</Text>
            </Pressable>
          );
        })}
        {s.contacts.length > 0 ? <Text style={styles.hint}>Hold a name to remove or block it.</Text> : null}
        {s.blocked.length > 0 ? (
          <Pressable onPress={() => setView('blocked')}>
            <Text style={styles.link}>Blocked people ({s.blocked.length})</Text>
          </Pressable>
        ) : null}

        {tip ? (
          <View style={styles.card}>
            <Text style={styles.rowText}>Make calls ring when the app is closed</Text>
            <Text style={styles.sub}>
              Some phones (Oppo, Xiaomi, Vivo and others) stop apps in the background. In Settings, open Line
              and allow it to run in the background: turn on Auto-launch or Allow background activity, and
              set battery use to Unrestricted. Never swipe Line away from the recent apps list with the
              force-stop option.
            </Text>
            <Button label="Open app settings" onPress={() => void Linking.openSettings()} />
            <Button
              label="Battery settings"
              color={colors.card}
              onPress={() =>
                void Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() =>
                  Linking.openSettings()
                )
              }
            />
            <Pressable onPress={dismissTip}>
              <Text style={styles.link}>Done, hide this</Text>
            </Pressable>
          </View>
        ) : null}

        {s.pushStatus ? <Text style={styles.hint}>{s.pushStatus}</Text> : null}
        <Button label="Test ringing (10 s)" color={colors.card} onPress={() => void controller.testPush()} />
      </ScrollView>
    );

  return (
    <View style={{ flex: 1 }}>
      {s.banner ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{s.banner}</Text>
        </View>
      ) : null}
      {body}
    </View>
  );
}

/* ---------- Incoming ---------- */
function IncomingScreen({ controller, s }: { controller: LineController; s: LineState }) {
  return (
    <View style={styles.fill}>
      <Text style={styles.sub}>Incoming call</Text>
      <Avatar name={s.peer ?? '?'} size={120} ringing />
      <Text style={styles.callName}>{s.peer}</Text>
      <View style={styles.actions}>
        <Button label="Decline" color={colors.red} onPress={() => controller.decline()} />
        <Button label="Accept" color={colors.green} onPress={() => controller.accept()} />
      </View>
    </View>
  );
}

/* ---------- In call ---------- */
function CallScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!s.connectedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [s.connectedAt]);

  const status =
    s.phase === 'ringing-out' ? 'Calling…' : s.phase === 'connecting' ? 'Connecting…' : 'Connected';
  const seconds = s.connectedAt ? Math.max(0, Math.floor((now - s.connectedAt) / 1000)) : 0;
  const connected = s.phase === 'connected';

  return (
    <View style={styles.fill}>
      <Avatar name={s.peer ?? '?'} size={120} ringing={s.phase === 'ringing-out'} />
      <Text style={styles.callName}>{s.peer}</Text>
      <Text style={styles.sub}>{status}</Text>
      <SignalBar signal={s.signal} />
      {s.banner && s.phase !== 'ringing-out' ? <Text style={styles.notice}>{s.banner}</Text> : null}
      {connected ? <Text style={styles.timer}>{formatTime(seconds)}</Text> : null}
      {s.callError ? <Text style={styles.error}>{s.callError}</Text> : null}
      <View style={styles.actions}>
        {connected ? (
          <>
            <Button
              label={s.muted ? 'Unmute' : 'Mute'}
              color={s.muted ? colors.accent : colors.card}
              onPress={() => controller.toggleMute()}
            />
            <Button
              label={s.speaker ? 'Speaker on' : 'Speaker'}
              color={s.speaker ? colors.accent : colors.card}
              onPress={() => controller.toggleSpeaker()}
            />
          </>
        ) : null}
        <Button
          label={s.phase === 'ringing-out' ? 'Cancel' : 'End'}
          color={colors.red}
          disabled={!s.canEnd}
          onPress={() => controller.end()}
        />
      </View>
    </View>
  );
}

/* ---------- Root ---------- */
export default function App() {
  const controller = useMemo(() => new LineController(nativePlatform, DEFAULT_SERVER), []);
  const s = useLine(controller);

  // Load the saved server address, then ask the server who is allowed to sign in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let saved: string | null = null;
      try {
        saved = await AsyncStorage.getItem(SERVER_KEY);
      } catch {
        // storage unavailable: use the default address
      }
      if (cancelled) return;
      const server = saved || DEFAULT_SERVER;
      controller.setServer(server);
      // Signed in before? Go straight in, without waiting for the server (this is how a call
      // opens from the lock screen). If the server is asleep, the banner says it is reconnecting.
      const session = await loadSession();
      if (session && !cancelled && !controller.getState().me) controller.restore(session.username, session.token);
      if (cancelled) return;
      // Only the sign-in screen needs this, so it no longer holds up a saved session.
      await controller.loadConfig(server);
    })();
    return () => {
      cancelled = true;
    };
  }, [controller]);

  // A rejected saved sign-in (expired, account removed) is forgotten.
  useEffect(() => {
    if (s.loginError) void clearSession();
  }, [s.loginError]);

  // Coming back to the app: reconnect right away (and retry the first load).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      const cur = controller.getState();
      if (cur.me) controller.reconnectIfNeeded();
      else if (!cur.configLoaded) void controller.loadConfig();
    });
    return () => sub.remove();
  }, [controller]);

  let body;
  if (!s.me) body = <AuthScreen controller={controller} s={s} />;
  else if (s.phase === 'ringing-in') body = <IncomingScreen controller={controller} s={s} />;
  else if (s.phase !== 'idle') body = <CallScreen controller={controller} s={s} />;
  else body = <ContactsScreen controller={controller} s={s} />;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
          {body}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20, paddingBottom: 48 },
  center: { alignItems: 'center', paddingVertical: 32 },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  title: { color: colors.text, fontSize: 34, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 15, marginBottom: 12 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, gap: 12, marginTop: 12 },
  input: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  rowText: { color: colors.text, fontSize: 18, fontWeight: '600' },
  tag: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  avatar: { backgroundColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.text, fontWeight: '700' },
  dot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.card,
  },
  actions2: { flexDirection: 'row', gap: 12, marginBottom: 16, flexWrap: 'wrap' },
  hint: { color: colors.muted, fontSize: 13, marginVertical: 8 },
  signalRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  signalBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 21 },
  signalBar: { width: 5, borderRadius: 2 },
  signalText: { color: colors.muted, fontSize: 13 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  banner: { backgroundColor: '#7a5b00', paddingVertical: 8, paddingHorizontal: 16 },
  bannerText: { color: '#ffe9a8', fontSize: 14, textAlign: 'center' },
  notice: { color: '#ffd479', marginBottom: 14, fontSize: 15 },
  error: { color: '#ff8a8e', fontSize: 15, marginVertical: 8 },
  link: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  callName: { color: colors.text, fontSize: 30, fontWeight: '700' },
  timer: { color: colors.text, fontSize: 22, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 12, marginTop: 28, flexWrap: 'wrap', justifyContent: 'center' },
  button: { paddingVertical: 14, paddingHorizontal: 26, borderRadius: 999, minWidth: 110, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
