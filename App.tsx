import Constants from 'expo-constants';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, KeyboardAvoidingView, Linking, Platform as RNPlatform, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { parseInvite } from './src/invite';
import { LineController, type LineState } from './src/line';
import { nativePlatform } from './src/platform';
import { AuthScreen } from './src/screens/AuthScreen';
import { CallScreen, IncomingScreen } from './src/screens/CallScreens';
import { InviteSheet } from './src/screens/InviteSheet';
import { MainScreen } from './src/screens/MainScreen';
import { clearSession, loadServer, loadSession } from './src/storage';
import { applyScheme, colors, fontFiles, type SchemeName } from './src/theme';

const DEFAULT_SERVER: string =
  (Constants.expoConfig?.extra as { defaultServer?: string } | undefined)?.defaultServer ??
  'https://line-wsrd.onrender.com';

function useLine(controller: LineController): LineState {
  return useSyncExternalStore(controller.subscribe, controller.getState);
}

export default function App() {
  const controller = useMemo(() => new LineController(nativePlatform, DEFAULT_SERVER), []);
  const s = useLine(controller);
  // If the fonts cannot load, the app still opens, in the phone's own font.
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  // Wait for the saved settings, so a light theme does not flash dark first.
  const [settingsReady, setSettingsReady] = useState(false);

  // Light, dark, or follow the phone. The palette is switched before the screens draw below, so
  // they all use the same colours on this render.
  const phoneScheme = useColorScheme();
  const mode = s.settings.theme;
  const scheme: SchemeName = mode === 'system' ? (phoneScheme === 'light' ? 'light' : 'dark') : mode;
  applyScheme(scheme);

  // Load the settings and the saved server address, then ask the server who is allowed to sign in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await controller.loadSettings();
      if (!cancelled) setSettingsReady(true);
      const saved = await loadServer();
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

  // A friend's invite (a scanned code or a tapped link) opens Line and asks "Add <name>?".
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    Linking.getInitialURL()
      .then((url) => {
        const name = parseInvite(url);
        if (alive && name) setInvite(name);
      })
      .catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => {
      const name = parseInvite(url);
      if (name) setInvite(name);
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const signOut = () => {
    void clearSession();
    controller.logout('');
  };

  let body;
  if ((!fontsLoaded && !fontError) || !settingsReady) body = <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  else if (!s.me) body = <AuthScreen controller={controller} s={s} />;
  else if (s.phase === 'ringing-in') body = <IncomingScreen controller={controller} s={s} />;
  else if (s.phase !== 'idle') body = <CallScreen controller={controller} s={s} />;
  else body = <MainScreen controller={controller} s={s} onSignOut={signOut} />;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
          {body}
        </KeyboardAvoidingView>
        {invite && s.me && s.phase === 'idle' ? (
          <InviteSheet key={invite} controller={controller} s={s} name={invite} onClose={() => setInvite(null)} />
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
