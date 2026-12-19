import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { nextRouteForUser, useAuth } from '../auth/AuthProvider';
import useBackNavigation from '../hooks/useBackNavigation';
import {
  AppButton,
  AppHeader,
  AppPressable,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui';
import { getConversationsRequest } from '../services/communication/communicationService';
import { colors, radii, spacing } from '../theme/tokens';

export default function MessagesScreen() {
  const { session } = useAuth();
  const goBack = useBackNavigation(nextRouteForUser(session?.user));
  const [conversations, setConversations] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const loadConversations = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const response = await getConversationsRequest(session, { page: 1, limit: 20 });
      setConversations(response.conversations || []);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load messages.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => loadConversations());
    const timer = setInterval(() => {
      if (active) loadConversations(true);
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadConversations]);

  const loadMore = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await getConversationsRequest(session, {
        page: pagination.page + 1,
        limit: pagination.limit,
      });
      setConversations((current) => [...current, ...(response.conversations || [])]);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load more conversations.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader
        onBack={goBack}
        rightAction={{ icon: 'bell-outline', onPress: () => router.push('/notifications'), accessibilityLabel: 'Notifications' }}
        showBack
        subtitle="Private conversations linked to your activity"
        title="Messages"
      />
      {loading ? <LoadingState message="Loading conversations..." /> : error && !conversations.length ? (
        <ErrorState message={error} onRetry={loadConversations} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <AppText color={colors.danger} variant="caption">{error}</AppText> : null}
          {conversations.map((conversation) => (
            <AppPressable
              accessibilityRole="button"
              key={conversation.id}
              onPress={() => router.push(`/conversation/${encodeURIComponent(conversation.id)}`)}
              style={styles.card}
            >
              <View style={styles.row}>
                <View style={styles.copy}>
                  <AppText numberOfLines={1} variant="h4">{conversation.peerName}</AppText>
                  <AppText color={colors.muted} numberOfLines={1} variant="caption">
                    {conversation.contextTitle}
                  </AppText>
                </View>
                {conversation.unreadCount ? (
                  <View style={styles.unread}>
                    <AppText color={colors.inverse} variant="caption">{conversation.unreadCount}</AppText>
                  </View>
                ) : null}
              </View>
              <AppText color={colors.textSecondary} numberOfLines={2} variant="body">
                {conversation.lastMessagePreview || 'Conversation started. Send a message.'}
              </AppText>
              {conversation.lastMessageAt ? (
                <AppText color={colors.muted} variant="caption">
                  {new Date(conversation.lastMessageAt).toLocaleString()}
                </AppText>
              ) : null}
            </AppPressable>
          ))}
          {!conversations.length ? (
            <EmptyState
              icon="message-outline"
              message="Open a conversation from an enquiry, booking, order, job application, or project proposal."
              title="No conversations yet"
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
  content: { alignSelf: 'center', width: '100%', maxWidth: 680, padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  copy: { flex: 1, gap: spacing.xxs },
  unread: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs },
});
