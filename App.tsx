import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchRemoteBundle, isApiConfigured, registerDevice } from './src/api';
import { AdBanner } from './src/components/AdBanner';
import { AlertBoard } from './src/components/AlertBoard';
import { CouponsTab } from './src/components/CouponsTab';
import { GamesTab } from './src/components/GamesTab';
import { GuideModal } from './src/components/GuideModal';
import { Header } from './src/components/Header';
import { HeroCard } from './src/components/HeroCard';
import { DEFAULT_GAMES, SEED_ALERTS, SEED_SCHEDULES } from './src/data/seedAlerts';
import { configureNotifications, registerForPushNotificationsAsync } from './src/notifications';
import {
  loadCachedAlerts,
  loadCachedSchedules,
  loadCoupons,
  loadGames,
  loadMeta,
  loadPushToken,
  saveCachedAlerts,
  saveCachedSchedules,
  saveCoupons,
  saveGames,
  saveMeta,
  savePushToken,
} from './src/storage';
import { RADIUS, useAppTheme } from './src/theme';
import type {
  AlertFilter,
  AlertItem,
  CouponItem,
  GameConfig,
  ScheduleItem,
  TabKey,
} from './src/types';
import {
  formatSyncAgo,
  isCouponExpired,
  isNumericId,
  isValidHttpUrl,
  mergeCoupons,
  slugify,
  sortAlerts,
  sortCoupons,
  sortSchedules,
  todayYmd,
} from './src/utils';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'board', label: '알림판' },
  { key: 'games', label: '게임 관리' },
  { key: 'coupons', label: '쿠폰함' },
];

function toDeviceGames(games: GameConfig[]) {
  return games.map(g => ({
    id: g.id,
    name: g.name,
    barotemId: g.barotemId,
    maint: g.maint,
    live: g.live,
    coupon: g.coupon,
  }));
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppInner />
    </SafeAreaProvider>
  );
}

function AppInner() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<TabKey>('board');
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [games, setGames] = useState<GameConfig[]>(() => DEFAULT_GAMES.map(g => ({ ...g })));
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>(() => SEED_ALERTS.map(a => ({ ...a })));
  const [schedules, setSchedules] = useState<ScheduleItem[]>(() =>
    SEED_SCHEDULES.map(s => ({ ...s })),
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isSynced, setIsSynced] = useState(false);
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [focusSearchKey, setFocusSearchKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const syncRemote = useCallback(
    async (silent: boolean) => {
      if (!isApiConfigured) {
        if (!silent) showToast('서버 주소가 아직 설정되지 않았어요');
        return;
      }
      setRefreshing(true);
      try {
        const bundle = await fetchRemoteBundle();
        if (!bundle) {
          if (!silent) showToast('최신 소식을 불러오지 못했어요');
          return;
        }
        const nowIso = new Date().toISOString();
        if (bundle.alerts && bundle.alerts.length > 0) {
          const sorted = sortAlerts(bundle.alerts);
          setAlerts(sorted);
          void saveCachedAlerts(sorted);
          setIsSynced(true);
        }
        if (bundle.coupons && bundle.coupons.length > 0) {
          const remoteCoupons = bundle.coupons;
          setCoupons(prev => sortCoupons(mergeCoupons(prev, remoteCoupons)));
        }
        if (bundle.schedules && bundle.schedules.length > 0) {
          const sorted = sortSchedules(bundle.schedules);
          setSchedules(sorted);
          void saveCachedSchedules(sorted);
        }
        setLastSyncAt(nowIso);
        await saveMeta({ lastSyncAt: nowIso, lastRemoteGeneratedAt: bundle.generatedAt });
        if (!silent) showToast('최신 소식으로 새로고침했어요');
      } catch {
        if (!silent) showToast('최신 소식을 불러오지 못했어요');
      } finally {
        setRefreshing(false);
      }
    },
    [showToast],
  );

  // 최초 실행: 로컬 저장소 복원 → 원격 동기화
  useEffect(() => {
    configureNotifications();
    let cancelled = false;
    (async () => {
      const [g, c, meta, token, cachedAlerts, cachedSchedules] = await Promise.all([
        loadGames(),
        loadCoupons(),
        loadMeta(),
        loadPushToken(),
        loadCachedAlerts(),
        loadCachedSchedules(),
      ]);
      if (cancelled) return;
      setGames(g);
      setCoupons(sortCoupons(c));
      if (cachedAlerts) {
        setAlerts(sortAlerts(cachedAlerts));
        setIsSynced(true);
      }
      if (cachedSchedules) setSchedules(sortSchedules(cachedSchedules));
      setLastSyncAt(meta.lastSyncAt ?? null);
      if (token) {
        setPushToken(token);
        setPushMessage('푸시 알림이 켜져 있어요.');
      }
      setHydrated(true);
      void syncRemote(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [syncRemote]);

  // 상태가 바뀌면 로컬 저장소에 자동 저장
  useEffect(() => {
    if (hydrated) void saveGames(games);
  }, [games, hydrated]);

  useEffect(() => {
    if (hydrated) void saveCoupons(coupons);
  }, [coupons, hydrated]);

  // 게임 설정이 바뀌면 서버에 알림 설정 재등록 (푸시 토큰 + 서버가 있을 때만)
  useEffect(() => {
    if (!hydrated || !isApiConfigured || !pushToken) return;
    const timer = setTimeout(() => {
      void registerDevice({
        token: pushToken,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        appVersion: Constants.expoConfig?.version,
        games: toDeviceGames(games),
      }).then(ok => {
        if (ok) void saveMeta({ pushRegisteredAt: new Date().toISOString() });
      });
    }, 900);
    return () => clearTimeout(timer);
  }, [games, hydrated, pushToken]);

  const openUrl = useCallback(
    async (url: string) => {
      if (!isValidHttpUrl(url)) return;
      try {
        await Linking.openURL(url);
      } catch {
        showToast('링크를 열 수 없어요');
      }
    },
    [showToast],
  );

  const copyCode = useCallback(
    async (code: string) => {
      try {
        await Clipboard.setStringAsync(code);
        showToast(`쿠폰 코드 복사됨 · ${code}`);
      } catch {
        showToast('클립보드에 복사하지 못했어요');
      }
    },
    [showToast],
  );

  const handleAddGame = (name: string, barotemId?: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (games.some(g => g.name.toLowerCase() === trimmed.toLowerCase())) return;
    const base = barotemId && isNumericId(barotemId) ? `bt-${barotemId}` : slugify(trimmed);
    const id = games.some(g => g.id === base) ? `${base}-${Date.now().toString(36)}` : base;
    const next: GameConfig = {
      id,
      barotemId: barotemId ? String(barotemId) : undefined,
      name: trimmed,
      source:
        barotemId && isNumericId(barotemId)
          ? '바로템 카테고리 · 공식 공지/방송/쿠폰'
          : '공식 공지 · 방송 · 쿠폰',
      maint: true,
      live: true,
      coupon: true,
      addedAt: todayYmd(),
    };
    setGames(prev => [...prev, next]);
  };

  const handleRemoveGame = (id: string) => {
    setGames(prev => prev.filter(g => g.id !== id));
  };

  const handleToggleGame = (id: string, field: 'maint' | 'live' | 'coupon') => {
    setGames(prev =>
      prev.map(g => {
        if (g.id !== id) return g;
        if (field === 'maint') return { ...g, maint: !g.maint };
        if (field === 'live') return { ...g, live: !g.live };
        return { ...g, coupon: !g.coupon };
      }),
    );
  };

  const handleAddCoupon = (game: string, code: string, reward: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      showToast('쿠폰 코드를 입력해 주세요');
      return;
    }
    if (coupons.some(c => c.code.trim().toUpperCase() === clean)) {
      showToast('이미 저장된 쿠폰 코드예요');
      return;
    }
    const item: CouponItem = {
      id: `c-${Date.now().toString(36)}`,
      game: game || '기타 게임',
      code: clean,
      reward: reward || undefined,
      used: false,
      createdAt: new Date().toISOString(),
      source: 'manual',
    };
    setCoupons(prev => sortCoupons([...prev, item]));
    showToast('쿠폰을 저장했어요');
  };

  const handleToggleCoupon = (id: string) => {
    setCoupons(prev =>
      sortCoupons(prev.map(c => (c.id === id ? { ...c, used: !c.used } : c))),
    );
  };

  const handleDeleteCoupon = (id: string) => {
    setCoupons(prev => prev.filter(c => c.id !== id));
    showToast('쿠폰을 지웠어요');
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      const result = await registerForPushNotificationsAsync();
      setPushMessage(result.message);
      if (!result.ok || !result.token) return;
      setPushToken(result.token);
      await savePushToken(result.token);
      await saveMeta({ pushRegisteredAt: new Date().toISOString() });
      if (!isApiConfigured) {
        setPushMessage(
          '푸시 토큰을 받았어요. 서버 주소(EXPO_PUBLIC_API_URL)를 설정하면 알림을 받을 수 있어요.',
        );
        return;
      }
      const registered = await registerDevice({
        token: result.token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        appVersion: Constants.expoConfig?.version,
        games: toDeviceGames(games),
      });
      setPushMessage(
        registered
          ? '푸시 알림이 켜졌어요. 서버에 기기 토큰을 등록했어요.'
          : '푸시 토큰은 받았지만 서버 등록에 실패했어요. 새로고침 후 다시 시도해 주세요.',
      );
    } finally {
      setPushBusy(false);
    }
  };

  const maintOn = games.filter(g => g.maint).length;
  const liveOn = games.filter(g => g.live).length;
  const couponOn = games.filter(g => g.coupon).length;
  const unusedCoupons = coupons.filter(c => !c.used && !isCouponExpired(c)).length;

  const badgeLabel = isApiConfigured && isSynced ? '1시간 자동 확인' : '기본 데이터';
  const syncNote = isApiConfigured
    ? lastSyncAt
      ? `서버 연결됨 · 마지막 동기화 ${formatSyncAgo(lastSyncAt)}`
      : '서버에서 최신 소식을 불러오는 중이에요…'
    : '기본 데이터 표시 중 · 서버 주소(EXPO_PUBLIC_API_URL)를 설정하면 매시간 갱신된 소식을 받아와요.';

  return (
    <View style={[styles.root, { backgroundColor: theme.ground, paddingTop: insets.top }]}>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Header
        onOpenGuide={() => setGuideOpen(true)}
        onPressAdd={() => {
          setTab('games');
          setFocusSearchKey(k => k + 1);
        }}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: 24 + insets.bottom,
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => syncRemote(false)}
            tintColor={theme.accentRice}
            colors={[theme.accentRice]}
            progressBackgroundColor={theme.card}
          />
        }
      >
        <HeroCard
          gamesCount={games.length}
          maintOn={maintOn}
          liveOn={liveOn}
          couponOn={couponOn}
          unusedCoupons={unusedCoupons}
          badgeLabel={badgeLabel}
          syncNote={syncNote}
        />

        {/* 세그먼트 탭 */}
        <View style={[styles.tabs, { backgroundColor: theme.card }]}>
          {TABS.map(t => {
            const selected = tab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.tabBtn,
                  {
                    backgroundColor: selected ? theme.key : 'transparent',
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: selected ? theme.onKey : theme.quiet,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'board' ? (
          <AlertBoard
            alerts={alerts}
            schedules={schedules}
            games={games}
            filter={filter}
            onChangeFilter={setFilter}
            onOpenUrl={openUrl}
            onRefresh={() => syncRemote(false)}
            refreshing={refreshing}
            syncNote={syncNote}
          />
        ) : null}

        {tab === 'games' ? (
          <GamesTab
            games={games}
            onAddGame={handleAddGame}
            onRemoveGame={handleRemoveGame}
            onToggleGame={handleToggleGame}
            focusSearchKey={focusSearchKey}
            showToast={showToast}
            onOpenUrl={openUrl}
            pushEnabled={pushToken !== null}
            pushBusy={pushBusy}
            pushMessage={pushMessage}
            onEnablePush={handleEnablePush}
            apiConfigured={isApiConfigured}
          />
        ) : null}

        {tab === 'coupons' ? (
          <CouponsTab
            coupons={coupons}
            games={games}
            onAddCoupon={handleAddCoupon}
            onToggleUsed={handleToggleCoupon}
            onDeleteCoupon={handleDeleteCoupon}
            onCopyCode={copyCode}
            showToast={showToast}
          />
        ) : null}
      </ScrollView>

      {/* 하단 고정 AdMob 배너 — Android 시스템 내비게이션 영역(insets.bottom) 위에 배치 */}
      <AdBanner bottomInset={insets.bottom} />

      <GuideModal visible={guideOpen} onClose={() => setGuideOpen(false)} />

      {toast ? (
        <View
          pointerEvents="none"
          style={[styles.toastWrap, { bottom: insets.bottom + 88 }]}
        >
          <View style={[styles.toast, { backgroundColor: theme.key }]}>
            <Text
              style={{ color: theme.onKey, fontSize: 13, fontWeight: '600', textAlign: 'center' }}
              numberOfLines={2}
            >
              {toast}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 5,
    borderRadius: RADIUS.pill,
  },
  tabBtn: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  toast: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: RADIUS.pill,
    maxWidth: '100%',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
