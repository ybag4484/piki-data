import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

import { RADIUS, ThemeColors, toneColors, useAppTheme } from '../theme';
import type { AlertTone } from '../types';

/** 공통 카드 */
export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        {
          backgroundColor: theme.card,
          borderRadius: RADIUS.card,
          padding: 18,
          gap: 12,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** 상태 배지 (점검 · 완료 / 라이브 · 요약 등) */
export function Badge({
  label,
  tone = 'neutral',
  style,
}: {
  label: string;
  tone?: AlertTone;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useAppTheme();
  const c = toneColors(theme, tone);
  return (
    <View
      style={[
        {
          backgroundColor: c.bg,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: RADIUS.pill,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      <Text style={{ color: c.text, fontSize: 11, fontWeight: '700', lineHeight: 15 }}>{label}</Text>
    </View>
  );
}

/** 카드 헤더 (제목 + 오른쪽 메타) */
export function CardHead({ title, meta }: { title: string; meta?: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.cardHead}>
      <Text style={[styles.cardTitle, { color: theme.text }]}>{title}</Text>
      {meta ? <Text style={[styles.cardMeta, { color: theme.quiet }]}>{meta}</Text> : null}
    </View>
  );
}

/** 필터/그룹 칩 (알약형) */
export function Chip({
  label,
  active,
  onPress,
  height = 40,
  small = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  height?: number;
  small?: boolean;
}) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        height,
        paddingHorizontal: small ? 13 : 15,
        borderRadius: RADIUS.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? theme.key : small ? theme.fill : theme.card,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: '600',
          color: active ? theme.onKey : theme.quiet,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** 알약형 보조/기본 버튼 */
export function PillButton({
  label,
  onPress,
  variant = 'ghost',
  disabled = false,
  style,
  accessibilityLabel,
  textStyle,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'card' | 'danger';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  textStyle?: StyleProp<TextStyle>;
}) {
  const theme = useAppTheme();
  const bg =
    variant === 'primary' ? theme.key : variant === 'card' ? theme.card : theme.fill;
  const color =
    variant === 'primary' ? theme.onKey : variant === 'danger' ? theme.red : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        {
          minHeight: 40,
          paddingHorizontal: 13,
          borderRadius: RADIUS.md,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: bg,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      <Text style={[{ fontSize: 13, fontWeight: '700', color }, textStyle]}>{label}</Text>
    </Pressable>
  );
}

/** 동그란 아이콘 버튼 (?, +, × 등) */
export function IconButton({
  glyph,
  onPress,
  accessibilityLabel,
  size = 44,
  background,
  glyphSize = 18,
}: {
  glyph: string;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  background?: string;
  glyphSize?: number;
}) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: 999,
        backgroundColor: background ?? theme.card,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <Text
        style={{
          color: theme.text,
          fontSize: glyphSize,
          fontWeight: '700',
          lineHeight: glyphSize + 3,
          textAlign: 'center',
          includeFontPadding: false,
        }}
      >
        {glyph}
      </Text>
    </Pressable>
  );
}

/** 커스텀 ON/OFF 스위치 */
export function Toggle({
  value,
  onValueChange,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      onPress={onValueChange}
      hitSlop={10}
      style={{
        width: 48,
        height: 28,
        borderRadius: 999,
        backgroundColor: value ? theme.key : theme.fillStrong,
        justifyContent: 'center',
        padding: 3,
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: value ? theme.onKey : theme.card,
          alignSelf: value ? 'flex-end' : 'flex-start',
        }}
      />
    </Pressable>
  );
}

/** 빈 상태 안내 박스 */
export function EmptyBox({ text }: { text: string }) {
  const theme = useAppTheme();
  return (
    <View
      style={{
        padding: 14,
        borderRadius: RADIUS.md,
        backgroundColor: theme.fill,
      }}
    >
      <Text style={{ fontSize: 13, color: theme.quiet, lineHeight: 19 }}>{text}</Text>
    </View>
  );
}

/** 색상 배지 텍스트용 간단 헬퍼 (테마 밖에서도 사용) */
export function badgeTextColor(theme: ThemeColors, tone: AlertTone): string {
  return toneColors(theme, tone).text;
}

const styles = StyleSheet.create({
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  cardMeta: {
    fontSize: 12,
    flexShrink: 0,
  },
});
