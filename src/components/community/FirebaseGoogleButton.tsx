import { useIdTokenAuthRequest } from 'expo-auth-session/providers/google';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { getFirebaseConfig } from '../../services/firebaseConfig';
import { useAppTheme } from '../../theme';
import { PillButton } from '../ui';

/**
 * Firebase 모드 전용 Google 로그인 버튼
 * - `expo-auth-session` 의 Google ID 토큰 요청 훅을 사용합니다.
 * - 미리보기 모드에서는 이 컴포넌트 자체가 마운트되지 않으므로 클라이언트 ID 가 없어도 안전합니다.
 * - 클라이언트 ID 가 하나도 없으면 설정 안내만 보여 줍니다.
 */
export function FirebaseGoogleLoginButton({
  onIdToken,
  onError,
  busy,
}: {
  onIdToken: (idToken: string) => Promise<void> | void;
  onError: (message: string) => void;
  busy?: boolean;
}) {
  const cfg = getFirebaseConfig();
  const webClientId = cfg?.googleWebClientId;
  const androidClientId = cfg?.googleAndroidClientId;
  const iosClientId = cfg?.googleIosClientId;

  if (!webClientId && !androidClientId && !iosClientId) {
    return (
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          Google 로그인 클라이언트 ID가 아직 없어요. FIREBASE_SETUP.md 를 보고
          EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID(또는 WEB) 값을 넣어 주세요.
        </Text>
      </View>
    );
  }

  return (
    <GoogleIdTokenButton
      webClientId={webClientId}
      androidClientId={androidClientId}
      iosClientId={iosClientId}
      onIdToken={onIdToken}
      onError={onError}
      busy={busy}
    />
  );
}

function GoogleIdTokenButton({
  webClientId,
  androidClientId,
  iosClientId,
  onIdToken,
  onError,
  busy,
}: {
  webClientId?: string;
  androidClientId?: string;
  iosClientId?: string;
  onIdToken: (idToken: string) => Promise<void> | void;
  onError: (message: string) => void;
  busy?: boolean;
}) {
  const theme = useAppTheme();
  const [prompting, setPrompting] = useState(false);
  const [request, , promptAsync] = useIdTokenAuthRequest({
    webClientId,
    androidClientId,
    iosClientId,
  });

  const handlePress = async () => {
    if (!request || prompting) return;
    setPrompting(true);
    try {
      const result = await promptAsync();
      if (!result) return;
      if (result.type !== 'success') {
        if (result.type === 'cancel' || result.type === 'dismiss') {
          onError('Google 로그인을 취소했어요');
        } else if (result.type === 'error') {
          onError(result.error?.message ?? 'Google 로그인에 실패했어요');
        }
        return;
      }
      const idToken = result.params?.id_token ?? result.authentication?.idToken ?? null;
      if (!idToken) {
        onError('Google ID 토큰을 받지 못했어요. 클라이언트 ID 설정을 확인해 주세요.');
        return;
      }
      await onIdToken(idToken);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPrompting(false);
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <PillButton
        label={prompting || busy ? 'Google 로그인 중…' : 'Google로 계속하기'}
        variant="primary"
        onPress={handlePress}
        disabled={!request || prompting || busy}
        style={{ height: 48 }}
      />
      <Text style={{ fontSize: 11, color: theme.faint, lineHeight: 15, textAlign: 'center' }}>
        Google 계정 선택 화면이 열려요 · 이메일·UID는 로그인 식별에만 사용해요
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(217, 143, 11, 0.14)',
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 17,
    color: '#B87408',
    fontWeight: '600',
  },
});
