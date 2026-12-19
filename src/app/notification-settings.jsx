import { useCallback, useEffect, useState } from 'react';
import { isRunningInExpoGo } from 'expo';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppText,
  ErrorState,
  InlineAlert,
  LoadingState,
} from '../components/ui';
import {
  getNotificationDevicesRequest,
  getNotificationPreferencesRequest,
  registerNotificationDeviceRequest,
  removeNotificationDeviceRequest,
  updateAllPushPreferencesRequest,
  updateNotificationPreferenceRequest,
} from '../services/communication/communicationService';
import { colors, radii, spacing } from '../theme/tokens';

function projectId() {
  return process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.easConfig?.projectId ||
    '';
}

export default function NotificationSettingsScreen() {
  const { session } = useAuth();
  const runningInExpoGo = isRunningInExpoGo();
  const [preferences, setPreferences] = useState([]);
  const [channels, setChannels] = useState({ emailAvailable: false, pushAvailable: false });
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [savingCategory, setSavingCategory] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [removingDevice, setRemovingDevice] = useState(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [preferenceResponse, deviceResponse] = await Promise.all([
        getNotificationPreferencesRequest(session),
        getNotificationDevicesRequest(session),
      ]);
      setPreferences(preferenceResponse.preferences || []);
      setChannels(preferenceResponse.channels || {});
      setDevices(deviceResponse.devices || []);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load notification settings.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    Promise.resolve().then(loadSettings);
  }, [loadSettings]);

  const updatePreference = async (item, channel, enabled) => {
    const key = `${item.category}:${channel}`;
    setSavingCategory(key);
    setError(null);
    const updated = {
      category: item.category,
      emailEnabled: channel === 'email' ? enabled : item.emailEnabled,
      pushEnabled: channel === 'push' ? enabled : item.pushEnabled,
    };
    const enableAllPush = channel === 'push' && enabled &&
      !preferences.some((preference) => preference.pushEnabled);
    try {
      if (channel === 'push' && enabled) {
        await enablePushForUser();
      }
      if (enableAllPush) {
        await updateAllPushPreferencesRequest(session, true);
        setPreferences((current) => current.map((preference) => ({
          ...preference,
          pushEnabled: true,
        })));
      } else {
        const response = await updateNotificationPreferenceRequest(session, updated);
        setPreferences((current) => current.map((preference) =>
          preference.category === item.category ? { ...preference, ...response } : preference
        ));
      }
    } catch (requestError) {
      setError(requestError?.message || 'Could not update notification preference.');
      await loadSettings();
    } finally {
      setSavingCategory(null);
    }
  };

  const enablePushForUser = async () => {
    if (Platform.OS === 'web') throw new Error('Push notifications are available in the mobile app only.');
    if (runningInExpoGo) {
      throw new Error('Remote push notifications require a development build. Expo Go is not supported.');
    }
    if (!channels.pushAvailable || !projectId()) {
      throw new Error('Push notifications need the app EAS project ID and server Expo push configuration.');
    }
    setPushBusy(true);
    try {
      const Notifications = await import('expo-notifications');
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'KonnectX updates',
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      }
      let permission = await Notifications.getPermissionsAsync();
      if (permission.status !== 'granted') {
        permission = await Notifications.requestPermissionsAsync();
      }
      if (permission.status !== 'granted') {
        throw new Error('Push permission was not granted. In-app notifications remain available.');
      }
      const result = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
      await registerNotificationDeviceRequest(session, result.data, Platform.OS);
      const deviceResponse = await getNotificationDevicesRequest(session);
      setDevices(deviceResponse.devices || []);
    } finally {
      setPushBusy(false);
    }
  };

  const removeDevice = async (deviceId) => {
    setRemovingDevice(deviceId);
    try {
      await removeNotificationDeviceRequest(session, deviceId);
      setDevices((current) => current.map((device) =>
        device.id === deviceId ? { ...device, isActive: false } : device
      ));
    } catch (requestError) {
      setError(requestError?.message || 'Could not remove this device.');
    } finally {
      setRemovingDevice(null);
    }
  };

  const reactivateDevice = async () => {
    setError(null);
    try {
      await enablePushForUser();
      await loadSettings();
    } catch (requestError) {
      setError(requestError?.message || 'Could not reactivate this device.');
    }
  };

  const pushSetupAvailable = channels.pushAvailable && Boolean(projectId()) &&
    Platform.OS !== 'web' && !runningInExpoGo;

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack subtitle="Choose how to receive updates" title="Notification Settings" />
      {loading ? <LoadingState message="Loading preferences..." /> : error && !preferences.length ? (
        <ErrorState message={error} onRetry={loadSettings} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <InlineAlert message={error} variant="error" /> : null}
          <InlineAlert
            message="In-app alerts are always available. The first time you enable push, phone permission is requested and all categories are enabled. You can turn off categories individually afterward."
            variant="info"
          />
          {!pushSetupAvailable ? (
            <InlineAlert
              message={Platform.OS === 'web'
                ? 'Push notifications are available in the native mobile app.'
                  : runningInExpoGo
                    ? 'Remote push notifications require a development build. Expo Go does not support them.'
                    : 'Push is not configured yet. Add the EAS project ID and Expo push server settings to enable it.'}
              variant="warning"
            />
          ) : null}
          {preferences.map((item) => (
            <View key={item.category} style={styles.card}>
              <AppText variant="h4">{item.label}</AppText>
              <View style={styles.settingRow}>
                <View style={styles.settingCopy}>
                  <AppText variant="label">In-app</AppText>
                  <AppText color={colors.muted} variant="caption">Always on</AppText>
                </View>
                <Switch value disabled trackColor={{ true: colors.primary }} />
              </View>
              <View style={styles.settingRow}>
                <View style={styles.settingCopy}>
                  <AppText variant="label">Email</AppText>
                  <AppText color={colors.muted} variant="caption">Send a brief update to your account email</AppText>
                </View>
                <Switch
                  accessibilityLabel={`${item.label} email notifications`}
                  disabled={savingCategory === `${item.category}:email`}
                  onValueChange={(enabled) => updatePreference(item, 'email', enabled)}
                  value={item.emailEnabled}
                  trackColor={{ true: colors.primary }}
                />
              </View>
              <View style={styles.settingRow}>
                <View style={styles.settingCopy}>
                  <AppText variant="label">Push</AppText>
                  <AppText color={colors.muted} variant="caption">
                    {pushSetupAvailable
                      ? 'Show important updates when you are away'
                      : runningInExpoGo ? 'Requires a development build' : 'Not configured'}
                  </AppText>
                </View>
                <Switch
                  accessibilityLabel={`${item.label} push notifications`}
                  disabled={(item.pushEnabled ? false : !pushSetupAvailable) ||
                    savingCategory === `${item.category}:push` || pushBusy}
                  onValueChange={(enabled) => updatePreference(item, 'push', enabled)}
                  value={item.pushEnabled}
                  trackColor={{ true: colors.primary }}
                />
              </View>
            </View>
          ))}
          <View style={styles.card}>
            <AppText variant="h4">Registered devices</AppText>
            {!devices.length ? (
              <AppText color={colors.muted} variant="caption">No push devices are registered.</AppText>
            ) : devices.map((device) => (
              <View key={device.id} style={styles.deviceRow}>
                <View style={styles.settingCopy}>
                  <AppText variant="label">{device.platform === 'ios' ? 'iPhone / iPad' : 'Android device'}</AppText>
                  <AppText color={colors.muted} variant="caption">
                    {device.isActive ? 'Push enabled' : 'Inactive'}
                  </AppText>
                </View>
                {device.isActive ? (
                  <AppButton
                    loading={removingDevice === device.id}
                    onPress={() => removeDevice(device.id)}
                    size="sm"
                    title="Remove"
                    variant="outline"
                  />
                ) : (
                  <AppButton
                    disabled={!pushSetupAvailable || pushBusy}
                    loading={pushBusy}
                    onPress={reactivateDevice}
                    size="sm"
                    title="Reactivate"
                    variant="outline"
                  />
                )}
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 680, padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  settingRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  settingCopy: { flex: 1, gap: spacing.xxs },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
});
