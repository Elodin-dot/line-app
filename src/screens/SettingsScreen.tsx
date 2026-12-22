import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';

import type { LineController, LineState } from '../line';
import { colors, type } from '../theme';
import { RINGTONES, ringtoneLabel, type RingtoneId } from '../ringtones';
import { THEME_MODES, type ThemeMode } from '../settings';
import { Button, Field, Header, Notice, PageHeader, Section, Segmented, SettingRow, ToggleRow } from '../ui';

type Page = null | 'password' | 'blocked' | 'background' | 'ringtone' | 'delete';

const VERSION = Constants.expoConfig?.version ?? '';

/*
 * To add a setting: add it in src/settings.ts, then add a ToggleRow (or SettingRow) to the
 * right Section below. Pages that need more room (like Change password) go in their own
 * component and get an entry in `Page`.
 */
export function SettingsScreen({
  controller,
  s,
  onSignOut,
}: {
  controller: LineController;
  s: LineState;
  onSignOut: () => void;
}) {
  const [page, setPage] = useState<Page>(null);
  const back = () => setPage(null);

  if (page === 'password') return <PasswordPage controller={controller} onBack={back} />;
  if (page === 'delete') return <DeletePage controller={controller} onBack={back} />;
  if (page === 'blocked') return <BlockedPage controller={controller} s={s} onBack={back} />;
  if (page === 'background') return <BackgroundPage controller={controller} s={s} onBack={back} />;
  if (page === 'ringtone') return <RingtonePage controller={controller} s={s} onBack={back} />;

  const set = controller.setSetting.bind(controller);
  const st = s.settings;
  return (
    <View style={{ flex: 1 }}>
      <Header title="Settings" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 8, paddingBottom: 40 }}>
        <Notice text={s.notice} />

        <Section title="Account">
          <SettingRow title={s.me ?? ''} caption="Signed in" />
          <SettingRow title="Change password" onPress={() => setPage('password')} />
          <SettingRow title="Sign out" danger onPress={onSignOut} />
          <SettingRow title="Delete account" caption="Removes your account and call list for good" danger last onPress={() => setPage('delete')} />
        </Section>

        <Section title="Appearance" note="System follows your phone's light or dark mode.">
          <View style={{ paddingVertical: 14 }}>
            <Segmented<ThemeMode>
              options={THEME_MODES.map((key) => ({ key, label: key === 'system' ? 'System' : key === 'light' ? 'Light' : 'Dark' }))}
              value={st.theme}
              onChange={(v) => set('theme', v)}
            />
          </View>
        </Section>

        <Section
          title="Calls"
          note="When Line is closed or the phone is locked, an incoming call follows your phone's notification settings.">
          <SettingRow title="Ringtone" caption={ringtoneLabel(st.ringtone)} onPress={() => setPage('ringtone')} />
          <ToggleRow title="Play the ringtone in the app" caption="Plays while Line is open" value={st.ringSound} onChange={(v) => set('ringSound', v)} />
          <ToggleRow title="Vibrate in the app" caption="Vibrates while Line is open" value={st.vibrate} onChange={(v) => set('vibrate', v)} />
          <ToggleRow title="Keep the screen on during calls" value={st.keepScreenOn} onChange={(v) => set('keepScreenOn', v)} />
          <ToggleRow
            title="Screen off at the ear"
            caption="Turns the screen off and locks touches when you hold the phone to your ear. Not used on speaker."
            value={st.screenOffAtEar}
            onChange={(v) => set('screenOffAtEar', v)}
          />
          <ToggleRow
            title="Noise cancellation"
            caption="Strong filter for traffic, fans and crowds. Off uses the phone's basic filter. Applies to your next call."
            value={st.noiseCancel}
            onChange={(v) => set('noiseCancel', v)}
          />
          <ToggleRow title="Show response time" caption="Milliseconds next to the signal bars" value={st.showPing} onChange={(v) => set('showPing', v)} last />
        </Section>

        <Section title="Privacy">
          <SettingRow
            title="Blocked people"
            caption={s.blocked.length === 0 ? 'No one is blocked' : `${s.blocked.length} blocked`}
            last
            onPress={() => setPage('blocked')}
          />
        </Section>

        <Section title="Background calling">
          <SettingRow
            title="Ring when Line is closed"
            caption={s.pushStatus || 'Check that your phone allows it'}
            last
            onPress={() => setPage('background')}
          />
        </Section>

        <Section title="About">
          <SettingRow title="Server" caption={s.server.replace(/^https?:\/\//, '')} />
          <SettingRow title="Version" caption={VERSION} />
          <SettingRow title="Privacy policy" onPress={() => void Linking.openURL(`${s.server.replace(/\/+$/, '')}/privacy`).catch(() => {})} />
          <SettingRow
            title="Last call setup"
            caption={
              s.lastSetup
                ? `${(s.lastSetup.ms / 1000).toFixed(1)} s from answering to audio${s.lastSetup.early ? ' (connected while ringing)' : ''}`
                : 'No call yet'
            }
            last
          />
        </Section>
      </ScrollView>
    </View>
  );
}

/* ---------- Change password ---------- */
function PasswordPage({ controller, onBack }: { controller: LineController; onBack: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const mismatch = again.length > 0 && next !== again ? 'The two new passwords are different.' : '';
  const save = async () => {
    if (next !== again) {
      setResult({ ok: false, message: 'The two new passwords are different.' });
      return;
    }
    setBusy(true);
    const r = await controller.changePassword(current, next);
    setBusy(false);
    setResult(r);
    if (r.ok) {
      setCurrent('');
      setNext('');
      setAgain('');
    }
  };

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <PageHeader title="Change password" onBack={onBack} />
      <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry textContentType="password" />
      <Field label="New password (at least 8 characters)" value={next} onChangeText={setNext} secureTextEntry textContentType="newPassword" />
      <Field label="New password again" value={again} onChangeText={setAgain} secureTextEntry textContentType="newPassword" error={mismatch} />
      {result ? (
        <Text style={[type.body, { marginBottom: 14, color: result.ok ? colors.online : colors.garnetText }]}>{result.message}</Text>
      ) : null}
      <Button label={busy ? 'Saving…' : 'Save password'} disabled={busy || !current || !next || !again} onPress={save} />
      <Text style={[type.caption, { marginTop: 14 }]}>Other phones that are already signed in stay signed in.</Text>
    </ScrollView>
  );
}

/* ---------- Delete account ---------- */
function DeletePage({ controller, onBack }: { controller: LineController; onBack: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async () => {
    setBusy(true);
    setError('');
    const r = await controller.deleteAccount(password);
    setBusy(false);
    if (!r.ok) setError(r.message); // on success the app is already back at the sign-in screen
  };

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <PageHeader title="Delete account" onBack={onBack} />
      <Text style={[type.body, { marginBottom: 12 }]}>
        This removes your account, your contacts and blocked list, your call list and the notification address of this phone. It cannot be undone, and your username becomes free for anyone to take.
      </Text>
      <Text style={[type.caption, { marginBottom: 18 }]}>
        Other people's own call lists may still show your username next to calls you had with them.
      </Text>
      <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" error={error} />
      <Button
        label={busy ? 'Deleting…' : 'Delete my account'}
        kind="danger"
        disabled={busy || !password}
        onPress={() =>
          Alert.alert('Delete this account?', 'This cannot be undone.', [
            { text: 'Keep my account', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void remove() },
          ])
        }
      />
    </ScrollView>
  );
}

/* ---------- Blocked people ---------- */
function BlockedPage({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 }}>
      <PageHeader title="Blocked people" onBack={onBack} />
      <Notice text={s.notice} />
      {s.blocked.length === 0 ? <Text style={[type.body, { color: colors.muted }]}>You have not blocked anyone.</Text> : null}
      <Section title={s.blocked.length ? 'Blocked' : ''} note={s.blocked.length ? 'After you unblock someone, add them again to call them.' : undefined}>
        {s.blocked.map((name, i) => (
          <SettingRow
            key={name}
            title={name}
            last={i === s.blocked.length - 1}
            right={<Button label="Unblock" kind="quiet" style={{ height: 40, paddingHorizontal: 16 }} onPress={() => void controller.unblockUser(name)} />}
          />
        ))}
      </Section>
    </ScrollView>
  );
}

/* ---------- Ringtone ---------- */
function RingtonePage({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  const [message, setMessage] = useState('');
  const chosen = s.settings.ringtone;

  // Stop any tone that is still playing when this page closes.
  useEffect(() => () => controller.stopRingtonePreview(), [controller]);

  const pick = async (id: RingtoneId) => {
    controller.setSetting('ringtone', id);
    setMessage('');
    const played = await controller.previewRingtone(id);
    if (!played && id === 'phone') {
      setMessage(
        "Line cannot play your phone's ringtone inside the app on this phone, so it uses Line's own ring while the app is open. When the phone is locked, your phone's ringtone still rings."
      );
    }
  };

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 }}>
      <PageHeader title="Ringtone" onBack={onBack} />
      <Section title="Choose a ringtone" note="Tap a ringtone to hear it. It rings when Line is open and when a call comes in with the phone locked.">
        {RINGTONES.map((r, i) => (
          <SettingRow
            key={r.id}
            title={r.label}
            caption={r.note}
            last={i === RINGTONES.length - 1}
            onPress={() => void pick(r.id)}
            right={chosen === r.id ? <Text style={[type.heading, { color: colors.brass }]}>✓</Text> : undefined}
          />
        ))}
      </Section>
      {message ? <Text style={[type.small, { marginBottom: 18 }]}>{message}</Text> : null}
      <Button label="Choose another sound in Android settings" kind="quiet" onPress={() => controller.openRingtoneSettings()} />
      <Text style={[type.caption, { marginTop: 10 }]}>
        Opens Android's own sound picker for incoming calls, so any sound on your phone can ring when the phone is
        locked. Line's own ring still plays while the app is open.
      </Text>
    </ScrollView>
  );
}

/* ---------- Ring when closed ---------- */
function BackgroundPage({ controller, s, onBack }: { controller: LineController; s: LineState; onBack: () => void }) {
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 }}>
      <PageHeader title="Ring when Line is closed" onBack={onBack} />
      <Notice text={s.notice} />
      <Text style={[type.body, { marginBottom: 6 }]}>{s.pushStatus || 'Checking this phone…'}</Text>
      <Text style={[type.small, { marginBottom: 22 }]}>
        Some phones (Oppo, Xiaomi, Vivo and others) stop apps that run in the background. In the phone settings
        for Line, turn on Auto-launch or Allow background activity, and set battery use to Unrestricted. Do not
        force-stop Line from the recent apps list: that stops calls from ringing until you open it again.
      </Text>
      <View style={{ gap: 12 }}>
        <Button label="Open phone settings for Line" kind="quiet" onPress={() => void Linking.openSettings()} />
        <Button
          label="Battery settings"
          kind="quiet"
          onPress={() =>
            void Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() => Linking.openSettings())
          }
        />
        <Button label="Send a test call (10 seconds)" onPress={() => void controller.testPush()} />
      </View>
      <Text style={[type.caption, { marginTop: 14 }]}>
        For the test, lock the phone right after tapping. It should ring like a real call.
      </Text>
    </ScrollView>
  );
}
