import {
  ADMOB_TEST_REWARDED_UNIT_ID,
  loadAdsModule,
  resolveRewardedUnitId,
} from './adsModule';

/**
 * 보상형 광고 (Rewarded Ad) 서비스
 *
 * - 공식 Google 테스트 Rewarded 광고 ID 를 기본값으로 두고, `EXPO_PUBLIC_ADMOB_REWARDED_ID` 로 교체할 수 있어요.
 * - Expo Go 처럼 AdMob 네이티브 모듈이 없는 미리보기 환경에서는 크래시 없이 **시뮬레이션 결과**를 돌려줍니다.
 *   (UI 쪽 `RewardedAdPreviewModal` 이 "광고 재생 중…" 모달을 띄워 흐름을 검증할 수 있게 함)
 * - 전면광고 · 앱오프닝 광고는 넣지 않습니다.
 */

export interface RewardedAdOutcome {
  /** 보상을 받을 자격이 생겼는지 */
  rewarded: boolean;
  /** Expo Go 미리보기 시뮬레이션 여부 */
  simulated: boolean;
  /** 사용자에게 보여줄 안내 문구 */
  message: string;
}

export const REWARDED_PREVIEW_MESSAGE =
  '미리보기 모드 · 실제 앱 빌드에서 광고 시청 후 지급';

/** 네이티브 AdMob 모듈이 없어 시뮬레이션(미리보기)로 동작하는지 */
export function isRewardedPreviewMode(): boolean {
  return loadAdsModule() === null;
}

export function getRewardedPreviewMessage(): string {
  return REWARDED_PREVIEW_MESSAGE;
}

/**
 * 보상형 광고를 표시하고 결과를 기다립니다.
 * - 네이티브 빌드: 실제 AdMob Rewarded 광고를 로드 → 표시 → EARNED_REWARD 여부 반환
 * - Expo Go 미리보기: `rewarded: true, simulated: true` 를 돌려줍니다. (모달에서 체험)
 */
export async function showRewardedAd(): Promise<RewardedAdOutcome> {
  const ads = loadAdsModule();
  if (!ads) {
    return { rewarded: true, simulated: true, message: REWARDED_PREVIEW_MESSAGE };
  }

  try {
    const unitId = resolveRewardedUnitId(ads) || ADMOB_TEST_REWARDED_UNIT_ID;
    const { RewardedAd, RewardedAdEventType, AdEventType } = ads;
    const rewarded = RewardedAd.createForAdRequest(unitId);

    return await new Promise<RewardedAdOutcome>(resolve => {
      let earned = false;
      let settled = false;
      let hideTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = (outcome: RewardedAdOutcome) => {
        if (settled) return;
        settled = true;
        try {
          if (hideTimer) clearTimeout(hideTimer);
          rewarded.removeAllListeners?.();
          rewarded.destroy?.();
        } catch {
          // 정리 실패는 무시
        }
        resolve(outcome);
      };

      rewarded.addAdEventListener(RewardedAdEventType.LOADED, () => {
        try {
          rewarded.show().catch(() => {
            finish({
              rewarded: false,
              simulated: false,
              message: '광고를 표시하지 못했어요. 잠시 후 다시 시도해 주세요.',
            });
          });
        } catch {
          finish({
            rewarded: false,
            simulated: false,
            message: '광고를 표시하지 못했어요. 잠시 후 다시 시도해 주세요.',
          });
        }
      });

      rewarded.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      });

      rewarded.addAdEventListener(AdEventType.CLOSED, () => {
        finish(
          earned
            ? { rewarded: true, simulated: false, message: '광고 시청 완료! 보상이 지급됐어요.' }
            : {
                rewarded: false,
                simulated: false,
                message: '광고를 끝까지 보지 않아 보상이 지급되지 않았어요.',
              },
        );
      });

      rewarded.addAdEventListener(AdEventType.ERROR, () => {
        finish({
          rewarded: false,
          simulated: false,
          message: '광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
        });
      });

      // 로드가 너무 오래 걸리면 실패로 처리
      hideTimer = setTimeout(() => {
        if (!earned) {
          finish({
            rewarded: false,
            simulated: false,
            message: '광고 응답이 없어요. 잠시 후 다시 시도해 주세요.',
          });
        }
      }, 20000);

      try {
        rewarded.load();
      } catch {
        finish({
          rewarded: false,
          simulated: false,
          message: '광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
        });
      }
    });
  } catch (err) {
    return {
      rewarded: false,
      simulated: false,
      message: err instanceof Error ? err.message : '광고를 표시하지 못했어요.',
    };
  }
}
