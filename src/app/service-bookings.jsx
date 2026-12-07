import { useCallback, useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppModal,
  AppPressable,
  AppText,
  Badge,
  DateField,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  useToast,
} from '../components/ui';
import MessageInteractionButton from '../components/MessageInteractionButton';
import {
  blockServiceDateRequest,
  getMyServicesRequest,
  getServiceAvailabilityRequest,
  getServiceBlockedDateRequest,
  getServiceBookingsRequest,
  unblockServiceDateRequest,
  updateServiceBookingRequest,
} from '../services/marketplace/marketplaceService';
import { colors, radii, spacing } from '../theme/tokens';
import { todayDateOnly } from '../utils/dateOnly';

function localDate(timeZone = 'UTC') {
  return todayDateOnly(timeZone);
}

function localDateTime(value, timeZone = 'UTC') {
  if (!value) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

const STATUS_TONES = {
  confirmed: 'success',
  completed: 'success',
  rejected: 'danger',
  cancelled: 'danger',
  reschedule_requested: 'warning',
  reschedule_proposed: 'warning',
  in_progress: 'info',
};

export default function ServiceBookingsScreen() {
  const params = useLocalSearchParams();
  const requestedView = Array.isArray(params.view) ? params.view[0] : params.view;
  const requestedRole = Array.isArray(params.role) ? params.role[0] : params.role;
  const view = requestedView === 'provider' ? 'provider' : 'customer';
  const role = ['professional', 'business'].includes(requestedRole) ? requestedRole : null;
  const { session } = useAuth();
  const { showToast } = useToast();
  const [bookings, setBookings] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [services, setServices] = useState([]);
  const [selectedServiceId, setSelectedServiceId] = useState(null);
  const [blockedDate, setBlockedDate] = useState(localDate());
  const [isDateBlocked, setIsDateBlocked] = useState(false);
  const [blockDateError, setBlockDateError] = useState(null);
  const [blockingDate, setBlockingDate] = useState(false);

  const [rescheduleBooking, setRescheduleBooking] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [rescheduleSlot, setRescheduleSlot] = useState(null);
  const [rescheduleError, setRescheduleError] = useState(null);
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false);
  const [savingReschedule, setSavingReschedule] = useState(false);

  const query = useMemo(() => ({
    view,
    ...(view === 'provider' && role ? { role } : {}),
    ...(fromDate ? { from: fromDate } : {}),
    ...(toDate ? { to: toDate } : {}),
    page: 1,
    limit: 20,
  }), [fromDate, role, toDate, view]);

  const loadBookings = useCallback(async () => {
    if (!session?.token) {
      setLoading(false);
      setError('Sign in to view service bookings.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getServiceBookingsRequest(session, query);
      setBookings(response.bookings || []);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load service bookings.');
    } finally {
      setLoading(false);
    }
  }, [query, session]);

  useEffect(() => {
    Promise.resolve().then(loadBookings);
  }, [loadBookings]);

  useEffect(() => {
    if (view !== 'provider' || !session?.token) return undefined;
    let active = true;
    getMyServicesRequest(session, { role: role || undefined, page: 1, limit: 50 })
      .then((response) => {
        if (!active) return;
        const owned = (response.services || []).filter((service) =>
          service.status === 'published' && service.bookingReadiness?.bookingEnabled
        );
        setServices(owned);
        setSelectedServiceId((current) => current || owned[0]?.id || null);
      })
      .catch((requestError) => {
        if (active) setBlockDateError(requestError?.message || 'Could not load provider services.');
      });
    return () => { active = false; };
  }, [role, session, view]);

  const loadMore = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = await getServiceBookingsRequest(session, {
        ...query,
        page: pagination.page + 1,
      });
      setBookings((current) => [...current, ...(response.bookings || [])]);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load more bookings.');
    } finally {
      setLoadingMore(false);
    }
  };

  const runAction = async (booking, action, reason) => {
    setActionId(booking.id);
    setError(null);
    try {
      await updateServiceBookingRequest(session, booking.id, { action, reason });
      showToast('Booking updated.', 'success');
      await loadBookings();
    } catch (requestError) {
      setError(requestError?.message || 'Could not update booking.');
    } finally {
      setActionId(null);
    }
  };

  const openReschedule = (booking) => {
    setRescheduleBooking(booking);
    setRescheduleDate(localDate(booking.timeZone));
    setRescheduleSlots([]);
    setRescheduleSlot(null);
    setRescheduleError(null);
  };

  const checkRescheduleSlots = async () => {
    if (!rescheduleBooking || !rescheduleDate.trim()) return;
    setLoadingRescheduleSlots(true);
    setRescheduleError(null);
    setRescheduleSlot(null);
    try {
      const options = rescheduleBooking.selectedOptions || {};
      const response = await getServiceAvailabilityRequest(rescheduleBooking.serviceId, {
        date: rescheduleDate.trim(),
        ...(options.packageIndex !== null && options.packageIndex !== undefined
          ? { packageIndex: options.packageIndex }
          : {}),
        ...(options.addonIndexes?.length ? { addonIndexes: options.addonIndexes.join(',') } : {}),
      });
      setRescheduleSlots(response.slots || []);
    } catch (requestError) {
      setRescheduleError(requestError?.message || 'Could not check the new date.');
    } finally {
      setLoadingRescheduleSlots(false);
    }
  };

  const submitReschedule = async () => {
    if (!rescheduleBooking || !rescheduleSlot) {
      setRescheduleError('Choose an available appointment time.');
      return;
    }
    const action = view === 'provider' ? 'propose_reschedule' : 'request_reschedule';
    setSavingReschedule(true);
    setRescheduleError(null);
    try {
      await updateServiceBookingRequest(session, rescheduleBooking.id, {
        action,
        requestedStartsAt: rescheduleSlot.startsAt,
      });
      setRescheduleBooking(null);
      showToast(view === 'provider' ? 'New time proposed to customer.' : 'Reschedule request sent to provider.', 'success');
      await loadBookings();
    } catch (requestError) {
      setRescheduleError(requestError?.message || 'Could not submit the reschedule request.');
    } finally {
      setSavingReschedule(false);
    }
  };

  const checkBlockedDate = async () => {
    if (!selectedServiceId || !blockedDate.trim()) return;
    setBlockDateError(null);
    try {
      const response = await getServiceBlockedDateRequest(session, selectedServiceId, blockedDate.trim());
      setIsDateBlocked(Boolean(response.blocked));
    } catch (requestError) {
      setBlockDateError(requestError?.message || 'Could not check this date.');
    }
  };

  const toggleBlockedDate = async () => {
    const service = services.find((item) => item.id === selectedServiceId);
    if (!service || !blockedDate.trim()) return;
    setBlockingDate(true);
    setBlockDateError(null);
    try {
      if (isDateBlocked) {
        await unblockServiceDateRequest(session, selectedServiceId, blockedDate.trim());
        setIsDateBlocked(false);
        showToast('Date reopened for bookings.', 'success');
      } else {
        await blockServiceDateRequest(session, selectedServiceId, role || service.providerRole, blockedDate.trim());
        setIsDateBlocked(true);
        showToast('Date blocked for new bookings.', 'success');
      }
    } catch (requestError) {
      setBlockDateError(requestError?.message || 'Could not update date availability.');
    } finally {
      setBlockingDate(false);
    }
  };

  const renderActions = (booking) => {
    if (view === 'provider') {
      if (booking.status === 'pending_confirmation') {
        return (
          <>
            <AppButton loading={actionId === booking.id} onPress={() => runAction(booking, 'accept')} size="sm" title="Accept" />
            <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'reject')} size="sm" title="Reject" variant="outline" />
          </>
        );
      }
      if (booking.status === 'confirmed') {
        return (
          <>
            <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'start')} size="sm" title="Start" />
            <AppButton disabled={Boolean(actionId)} onPress={() => openReschedule(booking)} size="sm" title="Propose new time" variant="secondary" />
            <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'no_show')} size="sm" title="No-show" variant="outline" />
          </>
        );
      }
      if (booking.status === 'in_progress') {
        return <AppButton loading={actionId === booking.id} onPress={() => runAction(booking, 'complete')} size="sm" title="Mark complete" />;
      }
      if (booking.status === 'reschedule_requested') {
        return (
          <>
            <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'accept_reschedule')} size="sm" title="Accept new time" />
            <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'reject_reschedule')} size="sm" title="Decline change" variant="outline" />
          </>
        );
      }
      return null;
    }

    if (booking.status === 'pending_confirmation' || booking.status === 'confirmed') {
      return (
        <>
          {booking.status === 'confirmed' ? (
            <AppButton disabled={Boolean(actionId)} onPress={() => openReschedule(booking)} size="sm" title="Request new time" variant="secondary" />
          ) : null}
          <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'cancel')} size="sm" title="Cancel booking" variant="outline" />
        </>
      );
    }
    if (booking.status === 'reschedule_proposed') {
      return (
        <>
          <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'accept_reschedule')} size="sm" title="Accept new time" />
          <AppButton disabled={Boolean(actionId)} onPress={() => runAction(booking, 'reject_reschedule')} size="sm" title="Decline change" variant="outline" />
        </>
      );
    }
    return null;
  };

  const title = view === 'provider' ? 'Received Bookings' : 'My Service Bookings';

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack title={title} />
      {loading ? <LoadingState message="Loading service bookings..." /> : error && !bookings.length ? (
        <ErrorState message={error} onRetry={loadBookings} />
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {error ? <InlineAlert message={error} variant="error" /> : null}
          <View style={styles.filters}>
            <AppText variant="subtitle" color={colors.text}>Filter appointment dates</AppText>
            <View style={styles.filterRow}>
              <DateField containerStyle={styles.flex} label="From" onChange={setFromDate} value={fromDate} />
              <DateField containerStyle={styles.flex} label="To" onChange={setToDate} value={toDate} />
            </View>
            <AppButton onPress={loadBookings} title="Apply date filter" variant="outline" />
          </View>

          {view === 'provider' ? (
            <View style={styles.filters}>
              <AppText variant="subtitle" color={colors.text}>Block a date for a service</AppText>
              {blockDateError ? <InlineAlert message={blockDateError} variant="error" /> : null}
              {services.length ? (
                <View style={styles.wrapRow}>
                  {services.map((service) => {
                    const selected = selectedServiceId === service.id;
                    return (
                      <AppPressable
                        key={service.id}
                        onPress={() => {
                          setSelectedServiceId(service.id);
                          setIsDateBlocked(false);
                        }}
                        style={[styles.pill, selected && styles.pillActive]}
                      >
                        <AppText variant="caption" color={selected ? colors.inverse : colors.textSecondary}>
                          {service.title}
                        </AppText>
                      </AppPressable>
                    );
                  })}
                </View>
              ) : (
                <AppText variant="caption" color={colors.muted}>
                  Publish a bookable service to manage its blocked dates.
                </AppText>
              )}
              <DateField
                allowClear={false}
                label="Date"
                minimumDate={localDate()}
                onChange={(value) => {
                  setBlockedDate(value);
                  setIsDateBlocked(false);
                }}
                value={blockedDate}
              />
              <View style={styles.actionRow}>
                <AppButton
                  containerStyle={styles.flex}
                  disabled={!selectedServiceId}
                  onPress={checkBlockedDate}
                  title="Check date"
                  variant="outline"
                />
                <AppButton
                  containerStyle={styles.flex}
                  disabled={!selectedServiceId}
                  loading={blockingDate}
                  onPress={toggleBlockedDate}
                  title={isDateBlocked ? 'Reopen date' : 'Block date'}
                  variant={isDateBlocked ? 'secondary' : 'outline'}
                />
              </View>
            </View>
          ) : null}

          {bookings.map((booking) => (
            <View key={booking.id} style={styles.card}>
              <View style={styles.heading}>
                <View style={styles.grow}>
                  <AppText variant="h4" color={colors.text}>{booking.serviceTitle}</AppText>
                  <AppText variant="caption" color={colors.muted}>
                    {localDateTime(booking.startsAt, booking.timeZone)}
                  </AppText>
                </View>
                <Badge label={booking.status.replace(/_/g, ' ')} variant={STATUS_TONES[booking.status] || 'neutral'} />
              </View>
              <AppText variant="caption" color={colors.textSecondary}>
                {view === 'provider' ? `Customer: ${booking.customerName}` : `Provider: ${booking.providerRole}`}
              </AppText>
              {view === 'provider' ? (
                <AppText variant="caption" color={colors.textSecondary}>
                  Contact: {booking.customerPhone}
                </AppText>
              ) : null}
              {booking.serviceLocation ? (
                <AppText variant="caption" color={colors.textSecondary}>Location: {booking.serviceLocation}</AppText>
              ) : null}
              {booking.customerNotes ? (
                <AppText variant="body" color={colors.textSecondary}>{booking.customerNotes}</AppText>
              ) : null}
              {booking.priceAmount !== null ? (
                <AppText variant="label" color={colors.primary}>
                  Estimate: {booking.priceCurrency} {Number(booking.priceAmount).toLocaleString()}
                </AppText>
              ) : null}
              {booking.requestedStartsAt ? (
                <InlineAlert
                  message={`${booking.status === 'reschedule_proposed' ? 'Proposed' : 'Requested'} time: ${localDateTime(booking.requestedStartsAt, booking.timeZone)}`}
                  variant="info"
                />
              ) : null}
              <AppText variant="caption" color={colors.muted}>
                {view === 'provider' ? 'Provider schedule time zone' : 'Appointment local time'}: {booking.timeZone}
              </AppText>
              <View style={styles.actions}>
                <MessageInteractionButton contextType="booking" contextId={booking.id} />
                {renderActions(booking)}
              </View>
            </View>
          ))}
          {!bookings.length ? (
            <EmptyState
              icon="calendar-blank-outline"
              message={view === 'provider'
                ? 'Requests for your own bookable services will appear here.'
                : 'Your requested, upcoming, and past service appointments will appear here.'}
              title={view === 'provider' ? 'No received bookings' : 'No service bookings yet'}
            />
          ) : null}
          {pagination?.hasMore ? (
            <AppButton loading={loadingMore} onPress={loadMore} title="Load more" variant="outline" />
          ) : null}
        </ScrollView>
      )}

      <AppModal
        actions={(
          <>
            <AppButton
              disabled={!rescheduleSlot}
              loading={savingReschedule}
              onPress={submitReschedule}
              title={view === 'provider' ? 'Propose this time' : 'Request this time'}
            />
            <AppButton onPress={() => setRescheduleBooking(null)} title="Cancel" variant="outline" />
          </>
        )}
        description={`Times are shown in ${rescheduleBooking?.timeZone || 'the provider time zone'}.`}
        onClose={() => setRescheduleBooking(null)}
        title={view === 'provider' ? 'Propose a new time' : 'Request a new time'}
        visible={Boolean(rescheduleBooking)}
      >
        {rescheduleError ? <InlineAlert message={rescheduleError} variant="error" /> : null}
        <DateField
          allowClear={false}
          label="New date"
          minimumDate={localDate(rescheduleBooking?.timeZone || 'UTC')}
          onChange={(value) => {
            setRescheduleDate(value);
            setRescheduleSlots([]);
            setRescheduleSlot(null);
          }}
          value={rescheduleDate}
        />
        <AppButton loading={loadingRescheduleSlots} onPress={checkRescheduleSlots} title="Check times" variant="secondary" />
        {rescheduleSlots.length ? (
          <View style={styles.wrapRow}>
            {rescheduleSlots.map((slot) => {
              const selected = rescheduleSlot?.startsAt === slot.startsAt;
              return (
                <AppPressable
                  key={slot.startsAt}
                  onPress={() => setRescheduleSlot(slot)}
                  style={[styles.pill, selected && styles.pillActive]}
                >
                  <AppText variant="caption" color={selected ? colors.inverse : colors.textSecondary}>
                    {localDateTime(slot.startsAt, rescheduleBooking?.timeZone)}
                  </AppText>
                </AppPressable>
              );
            })}
          </View>
        ) : null}
      </AppModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 700, padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  filters: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterRow: { flexDirection: 'row', gap: spacing.sm },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  grow: { flex: 1, gap: spacing.xxs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
