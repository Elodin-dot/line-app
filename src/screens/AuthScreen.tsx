import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';

import type { LineController, LineState } from '../line';
import { saveServer, saveSession } from '../storage';
import { colors, type } from '../theme';
import { Button, Field, LinkButton } from '../ui';

export function AuthScreen({ controller, s }: { controller: LineController; s: LineState }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [server, setServer] = useState(s.server);
  const [showServer, setShowServer] = useState(false);

  const retry = useCallback(async () => {
    const ok = await controller.loadConfig(server);
    if (ok) await saveServer(controller.getState().server);
  }, [controller, server]);

  const submit = async () => {
    const done = await controller.signIn(mode, username, password, invite);
    if (done) await saveSession(done.username, done.token);
  };

  const signup = mode === 'signup';
  return (
    <ScrollView contentContainerStyle={{ padding: 28, paddingTop: 56, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Text style={type.wordmark}>Line</Text>
      <View style={{ width: 44, height: 2, backgroundColor: colors.brass, marginTop: 10, marginBottom: 14 }} />
      <Text style={[type.body, { color: colors.muted, marginBottom: 36 }]}>
        {signup ? 'Create an account to start calling.' : 'Calls that feel like a phone call.'}
      </Text>

      {!s.configLoaded && !s.configError ? (
        <View style={{ alignItems: 'center', paddingVertical: 32 }}>
          <ActivityIndicator color={colors.brass} />
          <Text style={[type.small, { marginTop: 12 }]}>Reaching the server…</Text>
        </View>
      ) : null}

      {s.configError ? (
        <View style={{ marginBottom: 16, gap: 14 }}>
          <Text style={[type.body, { color: colors.garnetText }]}>{s.configError}</Text>
          <Button label="Try again" kind="quiet" onPress={retry} />
        </View>
      ) : null}

      {s.configLoaded ? (
        <>
          <Field label="Username" value={username} onChangeText={setUsername} textContentType="username" />
          <Field
            label={signup ? 'Password (at least 8 characters)' : 'Password'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType={signup ? 'newPassword' : 'password'}
          />
          {signup && s.inviteRequired ? (
            <Field label="Invite code" value={invite} onChangeText={setInvite} />
          ) : null}
          {s.loginError ? <Text style={[type.body, { color: colors.garnetText, marginBottom: 14 }]}>{s.loginError}</Text> : null}
          <Button
            label={s.busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
            disabled={s.busy}
            onPress={submit}
          />
          <View style={{ marginTop: 14 }}>
            <LinkButton
              align="center"
              label={signup ? 'I already have an account' : 'New here? Create an account'}
              onPress={() => setMode(signup ? 'login' : 'signup')}
            />
          </View>
        </>
      ) : null}

      <View style={{ marginTop: 40 }}>
        <LinkButton
          color={colors.muted}
          align="center"
          label={showServer ? 'Hide server address' : 'Server address'}
          onPress={() => setShowServer((v) => !v)}
        />
        {showServer ? (
          <View style={{ marginTop: 10 }}>
            <Field
              label="Server"
              value={server}
              onChangeText={setServer}
              placeholder="https://your-server.example.com"
              keyboardType="url"
            />
            <Button label="Save and reconnect" kind="quiet" onPress={retry} />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
