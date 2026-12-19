import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthProvider';
import {
  AppButton,
  AppHeader,
  AppIcon,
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
import { colors, gradients, radii, spacing } from '../../theme/tokens';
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

// Mirrors the server rule: the appointment address must include the city of
// at least one location the provider covers.
function normalizePhrase(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(' ') || '';
}

function addressCoversCity(address, city) {
  const phrase = normalizePhrase(city);
  return Boolean(phrase) && ` ${normalizePhrase(address)} `.includes(` ${phrase} `);
}

function serviceAreasFor(service) {
  return (service?.locations || []).filter((item) => typeof item?.city === 'string' && item.city.trim());
}

function areaLabel(area) {
  return [area.area, area.city, area.state].filter(Boolean).join(', ');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Appends the ticked city to the address unless it is already there.
function addCityToAddress(address, city) {
  const current = String(address || '').trim();
  if (!current) return city;
  if (addressCoversCity(current, city)) return current;
  return `${current}, ${city}`;
}

// Removes a city (and its leftover comma) when the checkbox is unticked.
function removeCityFromAddress(address, city) {
  const current = String(address || '').trim();
  const escaped = escapeRegExp(city.trim());
  if (!escaped) return current;
  let next = current.replace(new RegExp(`\\s*,\\s*${escaped}(?=\\s*(,|$))`, 'gi'), '');
  next = next.replace(new RegExp(`^${escaped}\\s*,\\s*`, 'i'), '');
  next = next.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
  return next
    .replace(/\s*,\s*(?=,|$)/g, '')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim();
}

function formatBookingDate(value, timeZone) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return parsed.toDateString();
  }
}

function formatBookingTimeRange(startsAt, endsAt, timeZone) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime())) return '';
  const options = { timeZone, hour: 'numeric', minute: '2-digit' };
  try {
    const startText = new Intl.DateTimeFormat(undefined, options).format(start);
    if (Number.isNaN(end.getTime())) return startText;
    const endText = new Intl.DateTimeFormat(undefined, options).format(end);
    return `${startText} – ${endText}`;
  } catch {
    return start.toLocaleTimeString();
  }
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
  const [submitError, setSubmitError] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [packageIndex, setPackageIndex] = useState(null);
  const [addonIndexes, setAddonIndexes] = useState([]);
  const [customerName, setCustomerName] = useState(session?.user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(session?.user?.phone || '');
  const [nameTouched, setNameTouched] = useState(Boolean(session?.user?.name));
  const [phoneTouched, setPhoneTouched] = useState(Boolean(session?.user?.phone));
  const [serviceLocation, setServiceLocation] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState(null);
  const idempotencyRef = useRef(null);
  // Fall back to the signed-in customer's profile until they edit the field,
  // so late session restore still prefills contact details.
  const resolvedCustomerName = nameTouched ? customerName : (session?.user?.name || '');
  const resolvedCustomerPhone = phoneTouched ? customerPhone : (session?.user?.phone || '');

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
      setSubmitError('Choose an available appointment time.');
      return;
    }
    const needsAddress = ['customer_location', 'hybrid'].includes(service.deliveryMethod);
    const address = serviceLocation.trim();
    const coveredAreas = serviceAreasFor(service);
    if (needsAddress) {
      if (!address) {
        setSubmitError('Enter the appointment address.');
        return;
      }
      if (coveredAreas.length && !coveredAreas.some((area) => addressCoversCity(address, area.city))) {
        const cities = [...new Set(coveredAreas.map((area) => area.city.trim()))];
        setSubmitError(
          `This provider only serves: ${coveredAreas.map(areaLabel).join('; ')}. `
          + `Your address must include the city, e.g. "12 MG Road, ${cities[0]}".`
        );
        return;
      }
    }
    setSubmitError(null);
    const payload = {
      startsAt: selectedSlot.startsAt,
      packageIndex,
      addonIndexes,
      deliveryMethod: service.deliveryMethod,
      serviceLocation: serviceLocation.trim() || null,
      customerName: resolvedCustomerName.trim(),
      customerPhone: resolvedCustomerPhone.trim(),
      customerNotes: customerNotes.trim() || null,
    };
    const payloadKey = JSON.stringify(payload);
    if (idempotencyRef.current?.payloadKey !== payloadKey) {
      idempotencyRef.current = { payloadKey, key: newIdempotencyKey() };
    }
    setSubmitting(true);
    setSubmitError(null);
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
      setSubmitError(requestError?.message || 'Could not send booking request.');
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
    const bookingTimeZone = booking.timeZone || service.timeZone || 'UTC';
    const bookingDate = formatBookingDate(booking.startsAt, bookingTimeZone);
    const bookingTime = formatBookingTimeRange(booking.startsAt, booking.endsAt, bookingTimeZone);
    const bookingPrice = booking.priceAmount !== null && booking.priceAmount !== undefined
      ? `${booking.priceCurrency || service.currency || 'INR'} ${Number(booking.priceAmount).toLocaleString()}`
      : null;
    const bookingReference = String(booking.id || '').slice(0, 8).toUpperCase();

    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader
          onBack={() => router.replace('/service-bookings?view=customer')}
          showBack
          title="Booking Requested"
        />
        <ScrollView contentContainerStyle={styles.successContent}>
          <LinearGradient colors={gradients.forest} style={styles.successHero}>
            <View style={styles.successIcon}>
              <AppIcon color={colors.inverse} name="calendar-check-outline" size={32} />
            </View>
            <AppText color="#8FE3BE" variant="overline">Request sent</AppText>
            <AppText color={colors.inverse} style={styles.successTitle} variant="h2">
              Your booking request is in
            </AppText>
            <AppText color="rgba(255,255,255,0.86)" style={styles.successSubtitle} variant="body">
              {service.providerName || 'The provider'} has received your request. Your slot is on hold until they respond.
            </AppText>
            <View style={styles.successSteps}>
              <View style={styles.successStep}>
                <View style={[styles.stepDot, styles.stepDotDone]}>
                  <AppIcon color={colors.primary} name="check" size={12} />
                </View>
                <AppText color={colors.inverse} variant="micro">Requested</AppText>
              </View>
              <View style={styles.stepLine} />
              <View style={styles.successStep}>
                <View style={styles.stepDot}>
                  <AppText color="#8FE3BE" variant="micro">2</AppText>
                </View>
                <AppText color="rgba(255,255,255,0.8)" variant="micro">Provider accepts</AppText>
              </View>
              <View style={styles.stepLine} />
              <View style={styles.successStep}>
                <View style={styles.stepDot}>
                  <AppText color="rgba(255,255,255,0.8)" variant="micro">3</AppText>
                </View>
                <AppText color="rgba(255,255,255,0.8)" variant="micro">Confirmed</AppText>
              </View>
            </View>
          </LinearGradient>

          <View style={styles.summaryCard}>
            <View style={styles.summaryHead}>
              <AppText color={colors.text} variant="subtitle">Booking summary</AppText>
              <Badge label="Pending confirmation" variant="warning" />
            </View>

            <View style={styles.summaryRow}>
              <View style={styles.summaryIcon}>
                <AppIcon color={colors.primary} name="briefcase-outline" size={18} />
              </View>
              <View style={styles.summaryCopy}>
                <AppText color={colors.muted} variant="caption">Service</AppText>
                <AppText color={colors.text} variant="label">{booking.serviceTitle || service.title}</AppText>
                {service.providerName ? (
                  <AppText color={colors.muted} variant="caption">by {service.providerName}</AppText>
                ) : null}
              </View>
            </View>

            {bookingDate ? (
              <View style={styles.summaryRow}>
                <View style={styles.summaryIcon}>
                  <AppIcon color={colors.primary} name="calendar-month-outline" size={18} />
                </View>
                <View style={styles.summaryCopy}>
                  <AppText color={colors.muted} variant="caption">Date</AppText>
                  <AppText color={colors.text} variant="label">{bookingDate}</AppText>
                </View>
              </View>
            ) : null}

            {bookingTime ? (
              <View style={styles.summaryRow}>
                <View style={styles.summaryIcon}>
                  <AppIcon color={colors.primary} name="clock-outline" size={18} />
                </View>
                <View style={styles.summaryCopy}>
                  <AppText color={colors.muted} variant="caption">Time</AppText>
                  <AppText color={colors.text} variant="label">{bookingTime}</AppText>
                  <AppText color={colors.muted} variant="caption">{bookingTimeZone.replace(/_/g, ' ')}</AppText>
                </View>
              </View>
            ) : null}

            {booking.serviceLocation ? (
              <View style={styles.summaryRow}>
                <View style={styles.summaryIcon}>
                  <AppIcon color={colors.primary} name="map-marker-outline" size={18} />
                </View>
                <View style={styles.summaryCopy}>
                  <AppText color={colors.muted} variant="caption">Appointment address</AppText>
                  <AppText color={colors.text} variant="label">{booking.serviceLocation}</AppText>
                </View>
              </View>
            ) : null}

            {bookingPrice ? (
              <View style={styles.summaryRow}>
                <View style={styles.summaryIcon}>
                  <AppIcon color={colors.primary} name="cash" size={18} />
                </View>
                <View style={styles.summaryCopy}>
                  <AppText color={colors.muted} variant="caption">Price estimate</AppText>
                  <AppText color={colors.text} variant="label">{bookingPrice}</AppText>
                  <AppText color={colors.muted} variant="caption">Estimate only — no payment is collected in the app.</AppText>
                </View>
              </View>
            ) : null}

            {bookingReference ? (
              <View style={styles.summaryFooter}>
                <AppText color={colors.muted} variant="caption">Booking reference</AppText>
                <AppText color={colors.text} variant="label">{bookingReference}</AppText>
              </View>
            ) : null}
          </View>

          <View style={styles.noticeBox}>
            <AppIcon color={colors.warning} name="clock-alert-outline" size={20} />
            <View style={styles.noticeCopy}>
              <AppText color={colors.warning} variant="label">Not confirmed yet</AppText>
              <AppText color={colors.textSecondary} variant="caption">
                The provider still needs to accept this appointment. You will be notified when they respond — you can track, message, or cancel the request from My Bookings.
              </AppText>
            </View>
          </View>

          <View style={styles.successActions}>
            <AppButton
              icon="calendar-check-outline"
              onPress={() => router.replace('/service-bookings?view=customer')}
              title="View my bookings"
            />
            <AppButton
              onPress={() => router.replace(`/service/${service.id}`)}
              title="Back to service"
              variant="outline"
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const needsLocation = ['customer_location', 'hybrid'].includes(service.deliveryMethod);
  const timeZone = availability?.timeZone || service.timeZone || 'UTC';
  const serviceAreas = serviceAreasFor(service);
  const coveredCities = [...new Set(serviceAreas.map((area) => area.city.trim()))];
  const cityGroups = coveredCities.map((city) => {
    const areas = serviceAreas.filter((area) => area.city.trim().toLowerCase() === city.toLowerCase());
    const detail = areas
      .map((area) => {
        const place = [area.area, area.state].filter(Boolean).join(', ');
        return `${place || city}${area.radiusKm ? ` · within ${area.radiusKm} km` : ''}`;
      })
      .join(' · ');
    return { city, detail };
  });
  const toggleServiceCity = (city) => {
    const next = addressCoversCity(serviceLocation, city)
      ? removeCityFromAddress(serviceLocation, city)
      : addCityToAddress(serviceLocation, city);
    setServiceLocation(next);
    if (submitError) setSubmitError(null);
  };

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
                      setSubmitError(null);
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
          <AppInput
            label="Your name"
            onChangeText={(value) => {
              setNameTouched(true);
              setCustomerName(value);
            }}
            value={resolvedCustomerName}
          />
          <AppInput
            keyboardType="phone-pad"
            label="Phone number"
            onChangeText={(value) => {
              setPhoneTouched(true);
              setCustomerPhone(value);
            }}
            value={resolvedCustomerPhone}
          />
          {needsLocation ? (
            <View style={styles.locationBlock}>
              <AppInput
                label="Appointment address"
                multiline
                onChangeText={(value) => {
                  setServiceLocation(value);
                  if (submitError) setSubmitError(null);
                }}
                placeholder={coveredCities.length
                  ? `Street / area, ${coveredCities[0]}`
                  : 'Enter the full appointment address'}
                value={serviceLocation}
              />
              {cityGroups.length ? (
                <View style={styles.areaBox}>
                  <View style={styles.areaHead}>
                    <AppIcon color={colors.primary} name="map-marker-radius-outline" size={16} />
                    <AppText color={colors.primary} style={styles.areaTitle} variant="label">
                      Provider service area
                    </AppText>
                  </View>
                  <AppText color={colors.textSecondary} variant="caption">
                    Tick the city where you need the service — it will be added to your address.
                  </AppText>
                  <View style={styles.areaList}>
                    {cityGroups.map((group) => {
                      const checked = addressCoversCity(serviceLocation, group.city);
                      return (
                        <AppPressable
                          key={group.city}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked }}
                          onPress={() => toggleServiceCity(group.city)}
                          style={[styles.checkRow, checked && styles.checkRowChecked]}
                        >
                          <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                            {checked ? <AppIcon color={colors.inverse} name="check" size={14} /> : null}
                          </View>
                          <View style={styles.checkCopy}>
                            <AppText color={colors.text} variant="label">{group.city}</AppText>
                            <AppText color={colors.muted} variant="caption">{group.detail}</AppText>
                          </View>
                        </AppPressable>
                      );
                    })}
                  </View>
                  <AppText color={colors.muted} variant="caption">
                    The provider only travels inside these areas, so your address must include one of these cities.
                  </AppText>
                </View>
              ) : null}
            </View>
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
        {submitError ? <InlineAlert message={submitError} variant="error" /> : null}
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
  locationBlock: {
    gap: spacing.sm,
  },
  areaBox: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  areaHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  areaTitle: {
    flex: 1,
  },
  areaList: {
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checkRowChecked: {
    borderColor: colors.primary,
    backgroundColor: '#F3FAF7',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  checkCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  successContent: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 600,
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  successHero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    borderRadius: radii.lg,
  },
  successIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(143,227,190,0.5)',
    marginBottom: spacing.xxs,
  },
  successTitle: {
    textAlign: 'center',
  },
  successSubtitle: {
    textAlign: 'center',
    maxWidth: 380,
  },
  successSteps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 420,
    marginTop: spacing.sm,
  },
  successStep: {
    alignItems: 'center',
    gap: spacing.xxs,
    maxWidth: 96,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  stepDotDone: {
    borderColor: '#8FE3BE',
    backgroundColor: '#8FE3BE',
  },
  stepLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginHorizontal: spacing.xxs,
    marginBottom: 18,
  },
  summaryCard: {
    padding: spacing.md,
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  summaryHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  summaryIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  summaryCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  summaryFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningSoft,
  },
  noticeCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  successActions: {
    gap: spacing.sm,
  },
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
