/** Small building blocks shared by every screen. Look and feel comes from ./theme. */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';

import type { Signal } from './line';
import { colors, fonts, radius, themed, type } from './theme';

export function formatTime(totalSeconds: number) {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/* ---------- Monogram: a person's initial in a brass-rimmed circle ---------- */
export function Monogram({
  name,
  size = 46,
  ringing = false,
  online,
}: {
  name: string;
  size?: number;
  ringing?: boolean;
  /** Shows the presence dot when set. */
  online?: boolean;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!ringing) return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [ringing, pulse]);

  return (
    <View style={{ width: size, height: size }}>
      {ringing ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pulse,
            {
              borderRadius: size,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
            },
          ]}
        />
      ) : null}
      <View style={[styles.monogram, { width: size, height: size, borderRadius: size / 2 }]}>
        <Text style={{ fontFamily: fonts.display, fontSize: size * 0.44, color: colors.brass }}>
          {name[0]?.toUpperCase()}
        </Text>
      </View>
      {online !== undefined ? (
        <View
          style={[
            styles.dot,
            { backgroundColor: online ? colors.online : colors.bg, borderColor: online ? colors.bg : colors.muted },
          ]}
        />
      ) : null}
    </View>
  );
}

/* ---------- Buttons ---------- */
type ButtonKind = 'primary' | 'quiet' | 'danger';

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const fill =
    kind === 'primary' ? colors.brass : kind === 'danger' ? colors.garnet : colors.surface;
  const ink = kind === 'primary' ? colors.onBrass : kind === 'danger' ? colors.onSolid : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: fill, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
        kind === 'quiet' && { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.hairline },
        style,
      ]}>
      <Text style={[type.button, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

/** A text-only action. */
export function LinkButton({
  label,
  onPress,
  color = colors.brass,
  align = 'flex-start',
}: {
  label: string;
  onPress: () => void;
  color?: string;
  align?: 'flex-start' | 'center' | 'flex-end';
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ alignSelf: align, paddingVertical: 6 }} accessibilityRole="button">
      <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color }}>{label}</Text>
    </Pressable>
  );
}

/** Round call buttons: Decline, Accept, Mute, Speaker, End. */
export function RoundButton({
  label,
  onPress,
  fill,
  ink = colors.onSolid,
  size = 76,
  disabled = false,
  outlined = false,
}: {
  label: string;
  onPress: () => void;
  fill: string;
  ink?: string;
  size?: number;
  disabled?: boolean;
  outlined?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: fill,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
        outlined && { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.hairline },
      ]}>
      <Text style={{ fontFamily: fonts.semibold, fontSize: size > 80 ? 16 : 14, color: ink }}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Fields ---------- */
export function Field({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[type.small, { marginBottom: 6 }]}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={colors.brass}
        {...props}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={[styles.input, focused && { borderColor: colors.brass }, error ? { borderColor: colors.garnet } : null]}
      />
      {error ? <Text style={[type.small, { color: colors.garnetText, marginTop: 6 }]}>{error}</Text> : null}
    </View>
  );
}

/* ---------- Layout pieces ---------- */
export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Text style={type.title} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

/** Back link plus a title, for pages inside Settings. */
export function PageHeader({ title, onBack, backLabel = 'Settings' }: { title: string; onBack: () => void; backLabel?: string }) {
  return (
    <View style={{ marginBottom: 18 }}>
      <LinkButton label={`‹  ${backLabel}`} onPress={onBack} />
      <Text style={[type.title, { marginTop: 6 }]} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

/** A heading above a group of rows. */
export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <View style={{ marginBottom: 28 }}>
      <Text style={[type.heading, { marginBottom: 6 }]}>{title}</Text>
      <View style={styles.group}>{children}</View>
      {note ? <Text style={[type.caption, { marginTop: 8 }]}>{note}</Text> : null}
    </View>
  );
}

/** One line in a settings group: title, optional caption, and a control or a chevron. */
export function SettingRow({
  title,
  caption,
  onPress,
  right,
  danger = false,
  last = false,
}: {
  title: string;
  caption?: string;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
  last?: boolean;
}) {
  const inner = (
    <View style={[styles.settingRow, !last && styles.divider]}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, danger && { color: colors.garnetText }]}>{title}</Text>
        {caption ? <Text style={[type.caption, { marginTop: 2 }]}>{caption}</Text> : null}
      </View>
      {right ?? (onPress ? <Text style={{ color: colors.muted, fontSize: 22 }}>›</Text> : null)}
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => pressed && { backgroundColor: colors.surfaceHi }}>
      {inner}
    </Pressable>
  );
}

/** A setting row with an on/off switch. */
export function ToggleRow({
  title,
  caption,
  value,
  onChange,
  last,
}: {
  title: string;
  caption?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  last?: boolean;
}) {
  return (
    <SettingRow
      title={title}
      caption={caption}
      last={last}
      right={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ false: colors.hairline, true: colors.brassSoft }}
          thumbColor={value ? colors.brass : colors.muted}
          ios_backgroundColor={colors.hairline}
        />
      }
    />
  );
}

/** A small row of choices where exactly one is picked (used for the theme). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.segment, on && { backgroundColor: colors.brass }]}>
            <Text style={{ fontFamily: on ? fonts.semibold : fonts.medium, fontSize: 14, color: on ? colors.onBrass : colors.muted }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A message that shows for a few seconds (notice from the controller). */
export function Notice({ text }: { text: string }) {
  if (!text) return null;
  return (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Text style={[type.body, { fontSize: 15 }]}>{text}</Text>
    </View>
  );
}

/** A thin strip under the header: "Reconnecting…" and similar. */
export function Banner({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <View style={styles.banner} accessibilityLiveRegion="polite">
      <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.warn, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

/* ---------- Signal strength ---------- */
export function SignalBar({ signal, showPing = true }: { signal: Signal; showPing?: boolean }) {
  const color = signal.level >= 3 ? colors.online : signal.level === 2 ? colors.warn : colors.garnetText;
  const ms = showPing && signal.rttMs !== null && signal.level > 0 ? `${signal.rttMs} ms` : '';
  return (
    <View style={styles.signalRow} accessibilityLabel={`Signal strength: ${signal.label}`}>
      <View style={styles.signalBars}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={{ width: 4, height: 4 + i * 3.5, borderRadius: 1.5, backgroundColor: i <= signal.level ? color : colors.hairline }}
          />
        ))}
      </View>
      <Text style={type.caption}>{signal.label}</Text>
      {ms ? <Text style={[type.caption, { opacity: 0.7 }]}>{ms}</Text> : null}
    </View>
  );
}

/* ---------- Tab bar ---------- */
export function TabBar<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <View style={styles.tabBar} accessibilityRole="tablist">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}>
            <View style={[styles.tabMark, { backgroundColor: on ? colors.brass : 'transparent' }]} />
            <Text style={{ fontFamily: on ? fonts.semibold : fonts.medium, fontSize: 14, color: on ? colors.text : colors.muted }}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const layout = StyleSheet.create({
  page: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
});

const styles = themed(() =>
  StyleSheet.create({
  monogram: {
    backgroundColor: colors.surfaceHi,
    borderWidth: StyleSheet.hairlineWidth * 3,
    borderColor: colors.brass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: colors.brass },
  dot: { position: 'absolute', right: -1, bottom: -1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  button: { height: 52, paddingHorizontal: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderWidth: 1,
    borderRadius: radius.field,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 16,
    paddingHorizontal: 14,
    height: 50,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 14, paddingBottom: 10 },
  group: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: colors.hairline, borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: colors.hairline },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, minHeight: 56 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: colors.hairline },
  notice: { borderLeftWidth: 2, borderLeftColor: colors.brass, backgroundColor: colors.surface, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 14 },
  banner: { backgroundColor: colors.warnBg, paddingVertical: 8, paddingHorizontal: 16 },
  signalRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  signalBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2.5, height: 18 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: colors.hairline, backgroundColor: colors.bg },
  tab: { flex: 1, alignItems: 'center', paddingBottom: 14, gap: 10 },
  tabMark: { width: 28, height: 2, borderRadius: 1 },
  segmented: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.hairline, borderRadius: radius.pill, padding: 3, backgroundColor: colors.surface },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 38, borderRadius: radius.pill },
  })
);
