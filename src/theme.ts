import { useColorScheme } from 'react-native';

/**
 * 쌀먹비서 피키 테마 — 집중 잘 되는 무채색·차콜 + 황금 쌀알(앰버) 포인트
 * (초록/올리브 계열은 의도적으로 사용하지 않음)
 */

export interface ThemeColors {
  mode: 'light' | 'dark';
  ground: string;
  card: string;
  fill: string;
  fillStrong: string;
  border: string;
  text: string;
  quiet: string;
  faint: string;
  key: string;
  onKey: string;
  accentRice: string;
  accentRiceText: string;
  accentRiceBg: string;
  green: string;
  greenBg: string;
  amber: string;
  amberBg: string;
  red: string;
  redBg: string;
  shadow: string;
  heroBg: string;
  heroCardBg: string;
  heroText: string;
  heroQuiet: string;
  heroBadgeBg: string;
  overlay: string;
  switchKnob: string;
}

export const lightTheme: ThemeColors = {
  mode: 'light',
  ground: '#F5F6F8',
  card: '#FFFFFF',
  fill: '#F1F2F4',
  fillStrong: '#E4E6EA',
  border: 'rgba(20, 22, 26, 0.08)',
  text: '#14161A',
  quiet: '#616670',
  faint: '#8F95A0',
  key: '#181A20',
  onKey: '#FFFFFF',
  accentRice: '#D98F0B',
  accentRiceText: '#B87408',
  accentRiceBg: 'rgba(217, 143, 11, 0.14)',
  green: '#16794B',
  greenBg: 'rgba(22, 121, 75, 0.12)',
  amber: '#B45309',
  amberBg: 'rgba(217, 143, 11, 0.14)',
  red: '#C82828',
  redBg: 'rgba(200, 40, 40, 0.11)',
  shadow: 'rgba(15, 18, 24, 0.12)',
  heroBg: '#171A21',
  heroCardBg: 'rgba(255, 255, 255, 0.12)',
  heroText: '#F7F8F3',
  heroQuiet: 'rgba(255, 255, 255, 0.72)',
  heroBadgeBg: 'rgba(255, 255, 255, 0.16)',
  overlay: 'rgba(15, 18, 24, 0.52)',
  switchKnob: '#FFFFFF',
};

export const darkTheme: ThemeColors = {
  mode: 'dark',
  ground: '#101114',
  card: '#191B20',
  fill: 'rgba(255, 255, 255, 0.06)',
  fillStrong: 'rgba(255, 255, 255, 0.12)',
  border: 'rgba(255, 255, 255, 0.08)',
  text: '#F3F4F6',
  quiet: '#A4AAB5',
  faint: '#737985',
  key: '#F3F4F6',
  onKey: '#14161A',
  accentRice: '#F2B438',
  accentRiceText: '#F2B438',
  accentRiceBg: 'rgba(242, 180, 56, 0.16)',
  green: '#4ADE80',
  greenBg: 'rgba(74, 222, 128, 0.14)',
  amber: '#F5BA3D',
  amberBg: 'rgba(245, 186, 61, 0.15)',
  red: '#F87171',
  redBg: 'rgba(248, 113, 113, 0.15)',
  shadow: 'rgba(0, 0, 0, 0.45)',
  heroBg: '#1B1F29',
  heroCardBg: 'rgba(255, 255, 255, 0.10)',
  heroText: '#F7F8F3',
  heroQuiet: 'rgba(255, 255, 255, 0.72)',
  heroBadgeBg: 'rgba(255, 255, 255, 0.16)',
  overlay: 'rgba(0, 0, 0, 0.62)',
  switchKnob: '#14161A',
};

export const RADIUS = {
  sm: 10,
  md: 12,
  lg: 14,
  card: 20,
  hero: 22,
  pill: 999,
} as const;

export const SPACE = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 14,
  xxl: 16,
  page: 16,
} as const;

/** 시스템 다크/라이트 모드에 따라 테마를 반환 */
export function useAppTheme(): ThemeColors {
  const scheme = useColorScheme();
  return scheme === 'dark' ? darkTheme : lightTheme;
}

export function resolveTheme(mode: 'light' | 'dark'): ThemeColors {
  return mode === 'dark' ? darkTheme : lightTheme;
}

/** 배지 tone → 색상 매핑 */
export function toneColors(theme: ThemeColors, tone: 'green' | 'amber' | 'red' | 'neutral') {
  switch (tone) {
    case 'green':
      return { bg: theme.greenBg, text: theme.green };
    case 'amber':
      return { bg: theme.amberBg, text: theme.amber };
    case 'red':
      return { bg: theme.redBg, text: theme.red };
    default:
      return { bg: theme.fillStrong, text: theme.quiet };
  }
}
