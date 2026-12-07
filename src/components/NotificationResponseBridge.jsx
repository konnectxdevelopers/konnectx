import { useEffect, useRef } from 'react';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { router } from 'expo-router';

function notificationUrl(response) {
  const url = response?.notification?.request?.content?.data?.url;
  return typeof url === 'string' && url.startsWith('/') &&
    !url.startsWith('//') && !url.includes('..')
    ? url
    : null;
}

export default function NotificationResponseBridge() {
  const lastHandled = useRef(null);

  useEffect(() => {
    if (Platform.OS === 'web' || (Platform.OS === 'android' && isRunningInExpoGo())) {
      return undefined;
    }
    let active = true;
    let subscription;
    const handleResponse = (response, Notifications) => {
      const requestId = response?.notification?.request?.identifier;
      if (!active || (requestId && lastHandled.current === requestId)) return;
      const url = notificationUrl(response);
      if (!url) return;
      lastHandled.current = requestId || url;
      router.push(url);
      Notifications.clearLastNotificationResponse();
    };

    import('expo-notifications').then((Notifications) => {
      if (!active) return;
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: false,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      subscription = Notifications.addNotificationResponseReceivedListener((response) =>
        handleResponse(response, Notifications)
      );
      handleResponse(Notifications.getLastNotificationResponse(), Notifications);
    }).catch((error) => {
      console.error('Notification navigation could not be initialized.', {
        message: error?.message || 'notifications_unavailable',
      });
    });

    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  return null;
}
