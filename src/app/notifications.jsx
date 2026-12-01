import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppPressable,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui';
import {
  getNotificationsRequest,
  markAllNotificationsReadRequest,
  updateNotificationRequest,
} from '../services/communication/communicationService';
import { colors, radii, spacing } from '../theme/tokens';

export default function NotificationsScreen() {
  const { session } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingNotification, setSavingNotification] = useState(null);
  const [error, setError] = useState(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await getNotificationsRequest(session, { page: 1, limit: 20 });
      setNotifications(response.notifications || []);
      setPagination(response.pagination || null);
      setUnreadCount(Number(response.unreadCount || 0));
    } catch (requestError) {
      setError(requestError?.message || 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    Promise.resolve().then(loadNotifications);
  }, [loadNotifications]);

  const openNotification = async (item) => {
    try {
      if (!item.isRead) {
        await updateNotificationRequest(session, item.id, 'mark_read');
        setNotifications((current) => current.map((notification) =>
          notification.id === item.id ? { ...notification, isRead: true } : notification
        ));
        setUnreadCount((count) => Math.max(0, count - 1));
      }
      if (item.targetUrl) router.push(item.targetUrl);
    } catch (requestError) {
      setError(requestError?.message || 'Could not open this notification.');
    }
  };

  const markAllRead = async () => {
    setSaving(true);
    setError(null);
    try {
      await markAllNotificationsReadRequest(session);
      setNotifications((current) => current.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch (requestError) {
      setError(requestError?.message || 'Could not mark notifications as read.');
    } finally {
      setSaving(false);
    }
  };

  const toggleNotificationRead = async (item) => {
    setSavingNotification(item.id);
    setError(null);
    const action = item.isRead ? 'mark_unread' : 'mark_read';
    try {
      await updateNotificationRequest(session, item.id, action);
      setNotifications((current) => current.map((notification) =>
        notification.id === item.id ? { ...notification, isRead: !item.isRead } : notification
      ));
      setUnreadCount((count) => Math.max(0, count + (item.isRead ? 1 : -1)));
    } catch (requestError) {
      setError(requestError?.message || 'Could not update this notification.');
    } finally {
      setSavingNotification(null);
    }
  };

  const loadMore = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await getNotificationsRequest(session, {
        page: pagination.page + 1,
        limit: pagination.limit,
      });
      setNotifications((current) => [...current, ...(response.notifications || [])]);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load more notifications.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader
        onBack={() => router.back()}
        rightAction={{ icon: 'cog-outline', onPress: () => router.push('/notification-settings'), accessibilityLabel: 'Notification settings' }}
        showBack
        subtitle={`${unreadCount} unread`}
        title="Notifications"
      />
      <View style={styles.toolbar}>
        <AppButton
          disabled={!unreadCount}
          loading={saving}
          onPress={markAllRead}
          size="sm"
          title="Mark all read"
          variant="outline"
        />
        <AppButton
          icon="message-outline"
          onPress={() => router.push('/messages')}
          size="sm"
          title="Messages"
          variant="outline"
        />
      </View>
      {loading ? <LoadingState message="Loading notifications..." /> : error && !notifications.length ? (
        <ErrorState message={error} onRetry={loadNotifications} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <AppText color={colors.danger} variant="caption">{error}</AppText> : null}
          {notifications.map((item) => (
            <View key={item.id} style={[styles.card, !item.isRead && styles.unreadCard]}>
              <AppPressable
                accessibilityRole="button"
                onPress={() => openNotification(item)}
                style={styles.cardContent}
              >
                <View style={styles.heading}>
                  <AppText numberOfLines={1} style={styles.title} variant="h4">{item.title}</AppText>
                  {!item.isRead ? <View style={styles.dot} /> : null}
                </View>
                <AppText color={colors.textSecondary} variant="body">{item.body}</AppText>
                <AppText color={colors.muted} variant="caption">
                  {new Date(item.createdAt).toLocaleString()}
                </AppText>
              </AppPressable>
              <AppButton
                disabled={savingNotification === item.id}
                loading={savingNotification === item.id}
                onPress={() => toggleNotificationRead(item)}
                size="sm"
                title={item.isRead ? 'Mark unread' : 'Mark read'}
                variant="ghost"
              />
            </View>
          ))}
          {!notifications.length ? (
            <EmptyState
              icon="bell-outline"
              message="Updates about messages, bookings, orders, and applications will appear here."
              title="You are all caught up"
            />
          ) : null}
          {pagination?.hasMore ? (
            <AppButton loading={loadingMore} onPress={loadMore} title="Load more" variant="outline" />
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  toolbar: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  content: { alignSelf: 'center', width: '100%', maxWidth: 680, padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  cardContent: { gap: spacing.sm },
  unreadCard: { borderColor: colors.primary },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary },
});
