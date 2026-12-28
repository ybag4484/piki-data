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
import { CommunityTab } from './src/components/CommunityTab';
import { CouponsTab } from './src/components/CouponsTab';
import { GamesTab } from './src/components/GamesTab';
import { GameSlotGateModal } from './src/components/GameSlotGateModal';
import { GuideModal } from './src/components/GuideModal';
import { Header } from './src/components/Header';
import { HeroCard } from './src/components/HeroCard';
import { useRewardedAd } from './src/components/RewardedAdModal';
import { SettingsModal } from './src/components/SettingsModal';
import { DEFAULT_GAMES, SEED_ALERTS, SEED_SCHEDULES } from './src/data/seedAlerts';
import {
  configureNotifications,
  ensureNotificationPermission,
  registerForPushNotificationsAsync,
  setQuietHoursChecker,
} from './src/notifications';
import { recordMission } from './src/services/community';
import {
  isNativeFcmAvailable,
  loadSubscribedTopics,
  syncTopicsForSettings,
  type PushTransport,
} from './src/services/push';
import { DEFAULT_PUSH_SETTINGS, isQuietAt, loadPushSettings, savePushSettings } from './src/services/settings';
import { FREE_GAME_SLOTS } from './src/services/rewardedQuota';
import {
  clearRemoteCache,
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
  PushSettings,
  RemoteBundle,
  ScheduleItem,
  TabKey,
} from './src/types';
import {
  filterActiveCoupons,
  formatSyncAgo,
  isNumericId,
  isValidHttpUrl,
  mergeCoupons,
  slugify,
  sortAlerts,
  sortCoupons,
  sortSchedules,
  todayYmd,
} from './src/utils';

const TABS: Array<{ key: TabKey; label: string; icon?: string; highlight?: boolean }> = [
  { key: 'board', label: '알림판' },
  { key: 'games', label: '게임 관리' },
  { key: 'coupons', label: '쿠폰함' },
  { key: 'community', label: '가짜 AI', icon: '💬', highlight: true },
];

/** 개인정보처리방침 공개 주소 (GitHub Pages public/privacy-policy.html) */
const PRIVACY_POLICY_URL = 'https://ybag4484.github.io/piki-data/privacy-policy.html';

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pushSettings, setPushSettings] = useState<PushSettings>(() => ({
    ...DEFAULT_PUSH_SETTINGS,
    kinds: { ...DEFAULT_PUSH_SETTINGS.kinds },
  }));
  const [pushTransport, setPushTransport] = useState<PushTransport>(() =>
    isNativeFcmAvailable() ? 'fcm' : 'local',
  );
  const [subscribedTopicCount, setSubscribedTopicCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isSynced, setIsSynced] = useState(false);
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushSettingsRef = useRef(pushSettings);
  const gamesRef = useRef(games);
  const [pendingGameAdd, setPendingGameAdd] = useState<{ name: string; barotemId?: string } | null>(null);
  const [gameGateOpen, setGameGateOpen] = useState(false);

  useEffect(() => {
    gamesRef.current = games;
  }, [games]);

  useEffect(() => {
    pushSettingsRef.current = pushSettings;
  }, [pushSettings]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  // 게임을 실제로 목록에 추가 (중복이면 false)
  const addGameNow = useCallback(
    (name: string, barotemId?: string): boolean => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      if (gamesRef.current.some(g => g.name.toLowerCase() === trimmed.toLowerCase())) return false;
      const base = barotemId && isNumericId(barotemId) ? `bt-${barotemId}` : slugify(trimmed);
      const id = gamesRef.current.some(g => g.id === base)
        ? `${base}-${Date.now().toString(36)}`
        : base;
      const next: GameConfig = {
        id,
        barotemId: barotemId ? String(barotemId) : undefined,
        name: trimmed,
        source:
          barotemId && isNumericId(barotemId)
            ? '자동 수집 · 공식 공지/방송/쿠폰'
            : '공식 공지 · 방송 · 쿠폰',
        maint: true,
        live: true,
        coupon: true,
        addedAt: todayYmd(),
      };
      gamesRef.current = [...gamesRef.current, next];
      setGames(prev => [...prev, next]);
      // 첫 가이드 미션: 게임 1개 추가 (+2P, 1회) — 실패해도 게임 추가 자체는 유지
      void recordMission('add_game').catch(() => {});
      return true;
    },
    [],
  );

  // 게임 등록 슬롯: 5개까지 무료, 6번째부터는 보상형 광고 1회 시청 후 추가
  const gameAddRewarded = useRewardedAd({
    showToast,
    previewTitle: '게임 슬롯 추가 (보상형 광고)',
    previewSubtitle: '광고 1회 시청 후 게임 1개를 더 추가할 수 있어요',
    onReward: () => {
      const pending = pendingGameAdd;
      if (!pending) return;
      const added = addGameNow(pending.name, pending.barotemId);
      setPendingGameAdd(null);
      if (added) showToast(`${pending.name} 추가 완료! 게임 슬롯이 늘어났어요`);
    },
  });

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const applyBundle = useCallback(async (bundle: RemoteBundle) => {
    const nowIso = new Date().toISOString();
    if (bundle.alerts && bundle.alerts.length > 0) {
      const sorted = sortAlerts(bundle.alerts);
      setAlerts(sorted);
      void saveCachedAlerts(sorted);
      setIsSynced(true);
    }
    if (bundle.coupons) {
      // 기한이 지난 쿠폰은 병합 결과에서도 자동 제외 (직접 추가한 expiresAt 없는 쿠폰은 유지)
      const nowMs = Date.now();
      const remoteCoupons = filterActiveCoupons(bundle.coupons, nowMs);
      setCoupons(prev =>
        sortCoupons(filterActiveCoupons(mergeCoupons(prev, remoteCoupons), nowMs)),
      );
    }
    if (bundle.schedules && bundle.schedules.length > 0) {
      const sorted = sortSchedules(bundle.schedules);
      setSchedules(sorted);
      void saveCachedSchedules(sorted);
    }
    setLastSyncAt(nowIso);
    await saveMeta({ lastSyncAt: nowIso, lastRemoteGeneratedAt: bundle.generatedAt });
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
        await applyBundle(bundle);
        if (!silent) showToast('최신 소식으로 새로고침했어요');
      } catch {
        if (!silent) showToast('최신 소식을 불러오지 못했어요');
      } finally {
        setRefreshing(false);
      }
    },
    [applyBundle, showToast],
  );

  // 캐시 초기화 → fetchRemoteBundle() 즉시 실행
  const handleClearCacheAndRefresh = useCallback(async () => {
    await clearRemoteCache();
    setSettingsOpen(false);
    if (!isApiConfigured) {
      showToast('캐시를 비웠어요 · 서버 주소(EXPO_PUBLIC_API_URL)가 아직 설정되지 않았어요');
      return;
    }
    setRefreshing(true);
    try {
      const bundle = await fetchRemoteBundle();
      if (!bundle) {
        showToast('캐시는 비웠지만 최신 소식을 불러오지 못했어요');
        return;
      }
      await applyBundle(bundle);
      showToast('캐시를 비우고 최신 소식을 다시 불러왔어요');
    } catch {
      showToast('캐시는 비웠지만 최신 소식을 불러오지 못했어요');
    } finally {
      setRefreshing(false);
    }
  }, [applyBundle, showToast]);

  // 최초 실행: 로컬 저장소 복원 → 원격 동기화
  useEffect(() => {
    configureNotifications();
    setQuietHoursChecker(() => isQuietAt(pushSettingsRef.current));
    let cancelled = false;
    (async () => {
      const [g, c, meta, token, cachedAlerts, cachedSchedules, storedSettings, topics] =
        await Promise.all([
          loadGames(),
          loadCoupons(),
          loadMeta(),
          loadPushToken(),
          loadCachedAlerts(),
          loadCachedSchedules(),
          loadPushSettings(),
          loadSubscribedTopics(),
        ]);
      if (cancelled) return;
      setGames(g);
      setCoupons(sortCoupons(filterActiveCoupons(c)));
      if (cachedAlerts) {
        setAlerts(sortAlerts(cachedAlerts));
        setIsSynced(true);
      }
      if (cachedSchedules) setSchedules(sortSchedules(cachedSchedules));
      setLastSyncAt(meta.lastSyncAt ?? null);
      setPushSettings(storedSettings);
      pushSettingsRef.current = storedSettings;
      setSubscribedTopicCount(topics.length);
      if (token) {
        setPushToken(token);
        setPushMessage('푸시 알림이 켜져 있어요.');
      }
      setHydrated(true);
      void syncRemote(true);
    })();
    return () => {
      cancelled = true;
      setQuietHoursChecker(null);
    };
  }, [syncRemote]);

  // 상태가 바뀌면 로컬 저장소에 자동 저장
  useEffect(() => {
    if (hydrated) void saveGames(games);
  }, [games, hydrated]);

  useEffect(() => {
    if (hydrated) void saveCoupons(coupons);
  }, [coupons, hydrated]);

  // 앱을 켜 둔 채 마감 시각이 지나도 쿠폰함에서 자동으로 사라지도록 1분마다 점검
  useEffect(() => {
    if (!hydrated) return;
    const pruneExpiredCoupons = () => {
      const nowMs = Date.now();
      setCoupons(prev => {
        const active = filterActiveCoupons(prev, nowMs);
        return active.length === prev.length ? prev : active;
      });
    };
    pruneExpiredCoupons();
    const timer = setInterval(pruneExpiredCoupons, 60_000);
    return () => clearInterval(timer);
  }, [hydrated]);

  // 설정이 바뀌면 저장 + FCM 토픽 구독/해제 동기화 (게임 설정 변경도 반영)
  useEffect(() => {
    if (!hydrated) return;
    void savePushSettings(pushSettings);
    const timer = setTimeout(() => {
      void syncTopicsForSettings(games, pushSettings).then(result => {
        setPushTransport(result.transport);
        setSubscribedTopicCount(result.subscribed.length);
        if (result.error) showToast('푸시 구독 상태를 일부 갱신하지 못했어요');
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [games, pushSettings, hydrated, showToast]);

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
        // 첫 가이드 미션: 쿠폰 1개 복사 (+2P, 1회) — 실패해도 복사 자체는 유지
        void recordMission('copy_coupon').catch(() => {});
      } catch {
        showToast('클립보드에 복사하지 못했어요');
      }
    },
    [showToast],
  );

  const handleAddGame = (name: string, barotemId?: string): boolean => {
    const trimmed = name.trim();
    if (!trimmed) return false;
    if (games.some(g => g.name.toLowerCase() === trimmed.toLowerCase())) return false;
    if (games.length >= FREE_GAME_SLOTS) {
      // 6번째 게임부터: 안내 모달 → 보상형 광고 1회 → 슬롯 +1 & 추가 완료
      setPendingGameAdd({ name: trimmed, barotemId });
      setGameGateOpen(true);
      return false;
    }
    return addGameNow(trimmed, barotemId);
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

  const handleChangeSettings = useCallback(
    (next: PushSettings) => {
      const wasOn = pushSettingsRef.current.pushEnabled;
      setPushSettings(next);
      if (!wasOn && next.pushEnabled) {
        // 전체 푸시를 다시 켤 때 알림 권한 확인 (expo-notifications 권한 요청과 동일 경로)
        void ensureNotificationPermission().then(res => {
          if (!res.granted) showToast(res.message);
        });
      }
    },
    [showToast],
  );

  const openPrivacyPolicy = useCallback(async () => {
    try {
      await Linking.openURL(PRIVACY_POLICY_URL);
    } catch {
      showToast('개인정보처리방침 링크를 열 수 없어요');
    }
  }, [showToast]);

  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      // 1) 알림 권한 (expo-notifications 공용 경로)
      const permission = await ensureNotificationPermission();
      if (!permission.granted) {
        setPushMessage(permission.message);
        return;
      }
      // 2) APK·개발 빌드 + google-services.json 이면 FCM 토픽 구독 경로
      if (isNativeFcmAvailable()) {
        const result = await syncTopicsForSettings(games, pushSettingsRef.current);
        setPushTransport(result.transport);
        setSubscribedTopicCount(result.subscribed.length);
        setPushMessage(
          result.error
            ? `FCM 토픽 구독 일부를 갱신하지 못했어요: ${result.error}`
            : `푸시 알림이 켜졌어요. FCM 토픽 ${result.subscribed.length}개를 구독했어요.`,
        );
        return;
      }
      // 3) Expo Go 등 네이티브 FCM 이 없으면 기존 Expo Push Token 경로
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
  const unusedCoupons = filterActiveCoupons(coupons).filter(c => !c.used).length;

  const badgeLabel = isApiConfigured && isSynced ? '10분 자동 확인' : '기본 데이터';
  const syncNote = isApiConfigured
    ? lastSyncAt
      ? `서버 연결됨 · 마지막 동기화 ${formatSyncAgo(lastSyncAt)}`
      : '서버에서 최신 소식을 불러오는 중이에요…'
    : '기본 데이터 표시 중 · 서버 주소(EXPO_PUBLIC_API_URL)를 설정하면 10분마다 갱신된 소식을 받아와요.';

  return (
    <View style={[styles.root, { backgroundColor: theme.ground, paddingTop: insets.top }]}>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Header
        onOpenGuide={() => setGuideOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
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

        {/* 세그먼트 탭 — 알림판 | 게임 관리 | 쿠폰함 | 💬 가짜 AI (4개 균등 너비) */}
        <View style={[styles.tabs, { backgroundColor: theme.card }]}>
          {TABS.map(t => {
            const selected = tab === t.key;
            const emphasized = Boolean(t.highlight) && !selected;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.tabBtn,
                  {
                    backgroundColor: selected
                      ? theme.key
                      : emphasized
                        ? theme.accentRiceBg
                        : 'transparent',
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View style={styles.tabLabelRow}>
                  {t.icon ? (
                    <Text style={{ fontSize: 13, lineHeight: 16 }}>{t.icon}</Text>
                  ) : null}
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{
                      fontSize: 13,
                      fontWeight: emphasized ? '800' : '700',
                      color: selected
                        ? theme.onKey
                        : emphasized
                          ? theme.accentRiceText
                          : theme.quiet,
                      flexShrink: 1,
                    }}
                  >
                    {t.label}
                  </Text>
                </View>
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
            focusSearchKey={0}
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

        {tab === 'community' ? <CommunityTab showToast={showToast} /> : null}
      </ScrollView>

      {/* 하단 고정 AdMob 배너 — Android 시스템 내비게이션 영역(insets.bottom) 위에 배치 */}
      <AdBanner bottomInset={insets.bottom} />

      <GuideModal visible={guideOpen} onClose={() => setGuideOpen(false)} />

      <SettingsModal
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={pushSettings}
        onChangeSettings={handleChangeSettings}
        pushTransport={pushTransport}
        subscribedTopicCount={subscribedTopicCount}
        appVersion={Constants.expoConfig?.version ?? '1.0.0'}
        onOpenPrivacy={() => void openPrivacyPolicy()}
        onClearCache={() => void handleClearCacheAndRefresh()}
        onRefreshNow={() => void syncRemote(false)}
        refreshing={refreshing}
        showToast={showToast}
      />

      {/* 게임 슬롯(6번째부터) 보상형 광고 안내 → 보상형 광고 → 추가 완료 */}
      <GameSlotGateModal
        visible={gameGateOpen && pendingGameAdd !== null}
        gameName={pendingGameAdd?.name ?? ''}
        currentCount={games.length}
        onCancel={() => {
          setGameGateOpen(false);
          setPendingGameAdd(null);
        }}
        onWatchAd={() => {
          setGameGateOpen(false);
          void gameAddRewarded.requestAd();
        }}
      />
      {gameAddRewarded.modal}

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
    gap: 4,
    padding: 4,
    borderRadius: RADIUS.pill,
  },
  tabBtn: {
    flex: 1,
    minWidth: 0,
    height: 42,
    paddingHorizontal: 2,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    maxWidth: '100%',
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
