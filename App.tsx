import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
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

import { LineController, type LineState } from './src/line';
import { nativePlatform } from './src/platform';

const DEFAULT_SERVER: string =
  (Constants.expoConfig?.extra as { defaultServer?: string } | undefined)?.defaultServer ??
  'https://line-wsrd.onrender.com';
const SERVER_KEY = 'line.server';
const NAME_KEY = 'line.name';
const PASS_KEY = 'line.passcode';
const TIP_KEY = 'line.tipDismissed';

// Saved sign-in, so the app can open straight onto a ringing call.
async function saveCreds(name: string, passcode: string) {
  try {
    await SecureStore.setItemAsync(NAME_KEY, name);
    await SecureStore.setItemAsync(PASS_KEY, passcode);
  } catch {
    // not saved: the person signs in again next time
  }
}
async function clearCreds() {
  try {
    await SecureStore.deleteItemAsync(NAME_KEY);
    await SecureStore.deleteItemAsync(PASS_KEY);
  } catch {
    // ignore
  }
}
async function loadCreds(): Promise<{ name: string; passcode: string } | null> {
  try {
    const name = await SecureStore.getItemAsync(NAME_KEY);
    if (!name) return null;
    return { name, passcode: (await SecureStore.getItemAsync(PASS_KEY)) ?? '' };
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

/* ---------- Login ---------- */
function LoginScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [server, setServer] = useState(s.server);
  const [passcode, setPasscode] = useState('');
  const [showServer, setShowServer] = useState(false);

  const retry = useCallback(async () => {
    const ok = await controller.loadConfig(server);
    if (ok) await AsyncStorage.setItem(SERVER_KEY, controller.getState().server).catch(() => {});
  }, [controller, server]);

  const pick = async (name: string) => {
    if (controller.login(name, passcode)) await saveCreds(name, passcode);
  };

  return (
    <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Line</Text>
      <Text style={styles.sub}>Pick who you are</Text>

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

      {s.configLoaded && s.passcodeRequired ? (
        <TextInput
          style={styles.input}
          value={passcode}
          onChangeText={setPasscode}
          placeholder="Passcode"
          placeholderTextColor={colors.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : null}

      {s.configLoaded
        ? s.people.map((name) => (
            <Pressable key={name} style={styles.row} onPress={() => pick(name)}>
              <Avatar name={name} />
              <Text style={styles.rowText}>{name}</Text>
            </Pressable>
          ))
        : null}

      {s.loginError ? <Text style={styles.error}>{s.loginError}</Text> : null}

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

/* ---------- Contacts ---------- */
function ContactsScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const onlineSet = useMemo(() => new Set(s.online), [s.online]);
  const reachableSet = useMemo(() => new Set(s.reachable), [s.reachable]);
  const contacts = s.people.filter((n) => n !== s.me);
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

  return (
    <View style={{ flex: 1 }}>
      {s.banner ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{s.banner}</Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.sub}>Signed in as</Text>
            <Text style={styles.rowText}>{s.me}</Text>
          </View>
          <Pressable
            onPress={() => {
              void clearCreds();
              controller.logout('');
            }}>
            <Text style={styles.link}>Switch</Text>
          </Pressable>
        </View>

        {s.notice ? <Text style={styles.notice}>{s.notice}</Text> : null}
        {s.pushStatus ? <Text style={styles.sub}>{s.pushStatus}</Text> : null}
        <Button label="Test ringing (10 s)" color={colors.card} onPress={() => void controller.testPush()} />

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

        {contacts.map((name) => {
          const online = onlineSet.has(name);
          const callable = online || reachableSet.has(name);
          return (
            <Pressable
              key={name}
              style={[styles.row, !callable && { opacity: 0.55 }]}
              onPress={() => controller.invite(name)}>
              <View>
                <Avatar name={name} />
                <View style={[styles.dot, { backgroundColor: online ? colors.green : colors.muted }]} />
              </View>
              <Text style={[styles.rowText, { flex: 1 }]}>{name}</Text>
              <Text style={[styles.tag, callable && { color: colors.green }]}>{callable ? 'Call' : 'Offline'}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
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
      const ok = await controller.loadConfig(saved || DEFAULT_SERVER);
      if (!ok || cancelled) return;
      // Signed in before? Go straight in (this is how a call opens from the lock screen).
      const creds = await loadCreds();
      if (creds && !cancelled && !controller.getState().me) controller.login(creds.name, creds.passcode);
    })();
    return () => {
      cancelled = true;
    };
  }, [controller]);

  // A rejected saved sign-in (wrong passcode, name removed) is forgotten.
  useEffect(() => {
    if (s.loginError) void clearCreds();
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
  if (!s.me) body = <LoginScreen controller={controller} s={s} />;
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
