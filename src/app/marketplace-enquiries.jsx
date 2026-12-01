import { useCallback, useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
} from '../components/ui';
import MessageInteractionButton from '../components/MessageInteractionButton';
import {
  listEnquiriesRequest,
  updateEnquiryRequest,
} from '../services/marketplace/marketplaceService';
import { colors, radii, spacing } from '../theme/tokens';

export default function MarketplaceEnquiriesScreen() {
  const params = useLocalSearchParams();
  const requestedView = Array.isArray(params.view) ? params.view[0] : params.view;
  const view = requestedView === 'sent' ? 'sent' : 'received';
  const { session } = useAuth();
  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState(null);

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await listEnquiriesRequest(session, view, { page: 1, limit: 20 });
      setEnquiries(response.enquiries || []);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load enquiries.');
    } finally {
      setLoading(false);
    }
  }, [session, view]);

  const loadMore = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = await listEnquiriesRequest(session, view, {
        page: pagination.page + 1,
        limit: pagination.limit,
      });
      setEnquiries((current) => [...current, ...(response.enquiries || [])]);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load more enquiries.');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(loadEnquiries);
  }, [loadEnquiries]);

  const setStatus = async (id, status) => {
    try {
      await updateEnquiryRequest(session, id, status);
      setEnquiries((current) => current.map((item) => item.id === id ? { ...item, status } : item));
    } catch (requestError) {
      setError(requestError?.message || 'Could not update enquiry status.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack title={view === 'sent' ? 'Sent enquiries' : 'Received enquiries'} />
      {loading ? <LoadingState message="Loading enquiries..." /> : error && !enquiries.length ? (
        <ErrorState message={error} onRetry={loadEnquiries} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <InlineAlert message={error} variant="error" /> : null}
          {enquiries.map((item) => (
            <View key={item.id} style={styles.card}>
              <View style={styles.heading}>
                <AppText variant="label" color={colors.text}>
                  {item.listingType} · {item.status}
                </AppText>
                <AppText variant="caption" color={colors.muted}>
                  {new Date(item.createdAt).toLocaleDateString()}
                </AppText>
              </View>
              <AppText variant="label" color={item.listingAvailable ? colors.textSecondary : colors.warning}>
                {item.listingAvailable ? item.listingTitle : 'Unavailable listing'}
              </AppText>
              <AppText variant="caption" color={colors.muted}>
                Preferred reply: {item.contactPreference || 'in_app'}
              </AppText>
              <AppText variant="body" color={colors.textSecondary}>
                {item.message}
              </AppText>
              <View style={styles.actions}>
                <MessageInteractionButton contextType="enquiry" contextId={item.id} />
                {view === 'received' && item.status !== 'closed' ? (
                  <>
                  {item.status !== 'replied' ? (
                    <AppButton onPress={() => setStatus(item.id, 'replied')} size="sm" title="Mark replied" variant="secondary" />
                  ) : null}
                  <AppButton onPress={() => setStatus(item.id, 'closed')} size="sm" title="Close" variant="outline" />
                  </>
                ) : null}
              </View>
            </View>
          ))}
          {!enquiries.length ? (
            <EmptyState
              icon="message-outline"
              message={view === 'sent' ? 'Your sent enquiries will appear here.' : 'Enquiries addressed to your listings will appear here.'}
              title={view === 'sent' ? 'No sent enquiries' : 'No received enquiries'}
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
  content: { alignSelf: 'center', width: '100%', maxWidth: 600, padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  heading: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
