import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppPressable,
  AppText,
  Badge,
  DateField,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  useToast,
} from '../../components/ui';
import {
  createServiceBookingRequest,
  getServiceAvailabilityRequest,
  getServiceDetailRequest,
} from '../../services/marketplace/marketplaceService';
import { colors, radii, spacing } from '../../theme/tokens';
import { todayDateOnly } from '../../utils/dateOnly';

function providerDate(timeZone) {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatSlot(dateValue, timeZone) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(dateValue));
}

function newIdempotencyKey() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export default function BookServiceScreen() {
  const { id } = useLocalSearchParams();
  const serviceId = Array.isArray(id) ? id[0] : id;
  const { session } = useAuth();
  const { showToast } = useToast();
  const [service, setService] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [date, setDate] = useState('');
  const [availability, setAvailability] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [packageIndex, setPackageIndex] = useState(null);
  const [addonIndexes, setAddonIndexes] = useState([]);
  const [customerName, setCustomerName] = useState(session?.user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(session?.user?.phone || '');
  const [serviceLocation, setServiceLocation] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState(null);
  const idempotencyRef = useRef(null);

  const loadService = useCallback(async () => {
    if (!serviceId) {
      setLoading(false);
      setError('Service ID is missing.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getServiceDetailRequest(serviceId);
      setService(response.service);
      setDate(providerDate(response.service?.timeZone || 'UTC'));
    } catch (requestError) {
      setError(requestError?.message || 'Could not load this service.');
    } finally {
      setLoading(false);
    }
  }, [serviceId]);

  useEffect(() => {
    Promise.resolve().then(loadService);
  }, [loadService]);

  const loadSlots = useCallback(async () => {
    if (!serviceId || !date.trim()) {
      setSlotsError('Enter a date in YYYY-MM-DD format.');
      return;
    }
    setLoadingSlots(true);
    setSlotsError(null);
    setSelectedSlot(null);
    try {
      const response = await getServiceAvailabilityRequest(serviceId, {
        date: date.trim(),
        ...(packageIndex !== null ? { packageIndex } : {}),
        ...(addonIndexes.length ? { addonIndexes: addonIndexes.join(',') } : {}),
      });
      setAvailability(response);
    } catch (requestError) {
      setAvailability(null);
      setSlotsError(requestError?.message || 'Could not load available times.');
    } finally {
      setLoadingSlots(false);
    }
  }, [addonIndexes, date, packageIndex, serviceId]);

  useEffect(() => {
    if (service?.isBookable && date) {
      Promise.resolve().then(loadSlots);
    }
  }, [date, loadSlots, service?.isBookable]);

  const toggleAddon = (index) => {
    setAddonIndexes((current) => current.includes(index)
      ? current.filter((value) => value !== index)
      : [...current, index].sort((a, b) => a - b));
    setSelectedSlot(null);
    idempotencyRef.current = null;
  };

  const submitBooking = async () => {
    if (!session?.token) {
      showToast('Sign in as a customer to request this booking.', 'info');
      router.push('/login');
      return;
    }
    if (!selectedSlot) {
      setSlotsError('Choose an available appointment time.');
      return;
    }
    const payload = {
      startsAt: selectedSlot.startsAt,
      packageIndex,
      addonIndexes,
      deliveryMethod: service.deliveryMethod,
      serviceLocation: serviceLocation.trim() || null,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerNotes: customerNotes.trim() || null,
    };
    const payloadKey = JSON.stringify(payload);
    if (idempotencyRef.current?.payloadKey !== payloadKey) {
      idempotencyRef.current = { payloadKey, key: newIdempotencyKey() };
    }
    setSubmitting(true);
    setSlotsError(null);
    try {
      const response = await createServiceBookingRequest(
        session,
        service.id,
        payload,
        idempotencyRef.current.key
      );
      setBooking(response.booking);
      idempotencyRef.current = null;
      showToast('Booking request sent. It is not confirmed or paid yet.', 'success');
    } catch (requestError) {
      setSlotsError(requestError?.message || 'Could not send booking request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Book a Service" />
        <LoadingState message="Loading service..." />
      </SafeAreaView>
    );
  }
  if (error || !service) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Book a Service" />
        <ErrorState message={error || 'Service was not found.'} onRetry={loadService} />
      </SafeAreaView>
    );
  }
  if (!service.isBookable) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Book a Service" />
        <View style={styles.messageWrap}>
          <EmptyState
            icon="calendar-remove-outline"
            message="This provider has not enabled direct booking for this service. You can enquire instead."
            title="Booking unavailable"
          />
          <AppButton onPress={() => router.back()} title="Back to service" variant="outline" />
        </View>
      </SafeAreaView>
    );
  }
  if (booking) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Booking Requested" />
        <View style={styles.messageWrap}>
          <Badge label="Pending provider confirmation" variant="warning" />
          <AppText variant="h3" color={colors.text}>{service.title}</AppText>
          <AppText variant="body" color={colors.textSecondary}>
            Your request was saved. The appointment is not confirmed until the provider accepts it.
          </AppText>
          <AppText variant="caption" color={colors.muted}>
            Payment is not collected or marked as paid by this request.
          </AppText>
          <AppButton onPress={() => router.replace('/service-bookings')} title="View my bookings" />
        </View>
      </SafeAreaView>
    );
  }

  const needsLocation = ['customer_location', 'hybrid'].includes(service.deliveryMethod);
  const timeZone = availability?.timeZone || service.timeZone || 'UTC';

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader
        onBack={() => router.back()}
        showBack
        subtitle={service.providerName || 'Provider'}
        title="Book a Service"
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <AppText variant="h3" color={colors.text}>{service.title}</AppText>
          <AppText variant="caption" color={colors.muted}>
            Provider time zone: {service.timeZone || 'UTC'}
          </AppText>
          <AppText variant="body" color={colors.textSecondary}>
            {service.durationValue} {service.durationUnit} · {service.deliveryMethod.replace(/_/g, ' ')}
          </AppText>
          <AppText variant="caption" color={colors.muted}>
            Requests require provider confirmation. Payment is handled separately.
          </AppText>
        </View>

        {service.packages?.length ? (
          <View style={styles.card}>
            <AppText variant="subtitle" color={colors.text}>Choose a package (optional)</AppText>
            <AppPressable
              onPress={() => {
                setPackageIndex(null);
                setSelectedSlot(null);
                idempotencyRef.current = null;
              }}
              style={[styles.option, packageIndex === null && styles.optionSelected]}
            >
              <AppText variant="label" color={packageIndex === null ? colors.primary : colors.text}>
                Standard service
              </AppText>
            </AppPressable>
            {service.packages.map((item, index) => (
              <AppPressable
                key={`${item.name}-${index}`}
                onPress={() => {
                  setPackageIndex(index);
                  setSelectedSlot(null);
                  idempotencyRef.current = null;
                }}
                style={[styles.option, packageIndex === index && styles.optionSelected]}
              >
                <AppText variant="label" color={colors.text}>
                  {item.name}{item.price !== null && item.price !== undefined
                    ? ` · ${service.currency || 'INR'} ${item.price}`
                    : ''}
                </AppText>
                {item.description ? (
                  <AppText variant="caption" color={colors.muted}>{item.description}</AppText>
                ) : null}
              </AppPressable>
            ))}
          </View>
        ) : null}

        {service.addons?.length ? (
          <View style={styles.card}>
            <AppText variant="subtitle" color={colors.text}>Optional add-ons</AppText>
            {service.addons.map((item, index) => {
              const selected = addonIndexes.includes(index);
              return (
                <AppPressable
                  key={`${item.name}-${index}`}
                  onPress={() => toggleAddon(index)}
                  style={[styles.option, selected && styles.optionSelected]}
                >
                  <AppText variant="label" color={colors.text}>
                    {selected ? '✓ ' : ''}{item.name}
                    {item.price !== null && item.price !== undefined
                      ? ` · ${service.currency || 'INR'} ${item.price}`
                      : ''}
                  </AppText>
                </AppPressable>
              );
            })}
          </View>
        ) : null}

        <View style={styles.card}>
          <AppText variant="subtitle" color={colors.text}>Appointment date</AppText>
          <DateField
            allowClear={false}
            label="Appointment date"
            minimumDate={todayDateOnly(service.timeZone || 'UTC')}
            onChange={(value) => {
              setDate(value);
              setAvailability(null);
              setSelectedSlot(null);
            }}
            value={date}
          />
          <AppButton loading={loadingSlots} onPress={loadSlots} title="Check availability" variant="secondary" />
          {slotsError ? <InlineAlert message={slotsError} variant="error" /> : null}
          {availability?.slots?.length ? (
            <View style={styles.slots}>
              {availability.slots.map((slot) => {
                const selected = selectedSlot?.startsAt === slot.startsAt;
                return (
                  <AppPressable
                    key={slot.startsAt}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setSelectedSlot(slot);
                      idempotencyRef.current = null;
                    }}
                    style={[styles.slot, selected && styles.slotSelected]}
                  >
                    <AppText variant="label" color={selected ? colors.inverse : colors.text}>
                      {formatSlot(slot.startsAt, timeZone)}
                    </AppText>
                    <AppText variant="caption" color={selected ? colors.inverse : colors.muted}>
                      {slot.price.currency} {Number(slot.price.totalAmount).toLocaleString()}
                    </AppText>
                  </AppPressable>
                );
              })}
            </View>
          ) : availability ? (
            <EmptyState
              icon="calendar-blank-outline"
              message="There are no bookable times for this date. Try another date."
              title="No times available"
            />
          ) : null}
        </View>

        <View style={styles.card}>
          <AppText variant="subtitle" color={colors.text}>Contact details</AppText>
          <AppInput label="Your name" onChangeText={setCustomerName} value={customerName} />
          <AppInput
            keyboardType="phone-pad"
            label="Phone number"
            onChangeText={setCustomerPhone}
            value={customerPhone}
          />
          {needsLocation ? (
            <AppInput
              label="Appointment address"
              multiline
              onChangeText={setServiceLocation}
              placeholder="Include the city in the provider's service area."
              value={serviceLocation}
            />
          ) : null}
          <AppInput
            label="Notes for provider (optional)"
            maxLength={2000}
            multiline
            onChangeText={setCustomerNotes}
            value={customerNotes}
          />
          <AppText variant="caption" color={colors.muted}>
            Contact details are shown only to you and the provider for this booking.
          </AppText>
        </View>

        {selectedSlot ? (
          <View style={styles.priceCard}>
            <AppText variant="label" color={colors.text}>Price estimate</AppText>
            <AppText variant="h3" color={colors.primary}>
              {selectedSlot.price.currency} {Number(selectedSlot.price.totalAmount).toLocaleString()}
            </AppText>
            <AppText variant="caption" color={colors.muted}>
              This is a booking estimate, not a payment or charge.
            </AppText>
          </View>
        ) : null}
        <AppButton
          disabled={!selectedSlot || submitting}
          loading={submitting}
          onPress={submitBooking}
          title={session?.token ? 'Request appointment' : 'Sign in to book'}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 600, padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  option: {
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    gap: spacing.xxs,
  },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  slot: {
    minWidth: 112,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  priceCard: {
    padding: spacing.md,
    gap: spacing.xs,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceMuted,
  },
  messageWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg, gap: spacing.md },
});
