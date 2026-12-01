import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  useToast,
} from '../../components/ui';
import {
  createCommerceAddressRequest,
  createCommerceOrderRequest,
  getBusinessOrdersRequest,
  getCommerceAddressesRequest,
  getCommerceCartRequest,
  getCommerceOrderDetailRequest,
  getCommerceOrdersRequest,
  removeCommerceCartItemRequest,
  updateBusinessOrderRequest,
  updateCommerceOrderRequest,
  updateCommerceCartItemRequest,
} from '../../services/marketplace/marketplaceService';
import { colors, radii, spacing } from '../../theme/tokens';
import MessageInteractionButton from '../../components/MessageInteractionButton';

const EMPTY_ADDRESS = {
  label: 'Home',
  fullName: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'India',
  isDefault: false,
};

function formatMoney(value, currency = 'INR') {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 'Amount unavailable';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function humanize(value) {
  return String(value || 'unknown')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function CommerceCard({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function ChoiceRow({ active, description, label, onPress }) {
  return (
    <AppPressable
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.choice, active && styles.choiceActive]}
    >
      <View style={styles.choiceCopy}>
        <AppText variant="label" color={active ? colors.primary : colors.text}>{label}</AppText>
        {description ? <AppText variant="caption" color={colors.muted}>{description}</AppText> : null}
      </View>
      <View style={[styles.radio, active && styles.radioActive]}>
        {active ? <View style={styles.radioDot} /> : null}
      </View>
    </AppPressable>
  );
}

function OrderSummaryCard({ order, onPress }) {
  return (
    <AppPressable onPress={onPress} style={styles.orderCard}>
      <View style={styles.rowBetween}>
        <AppText variant="label" color={colors.text}>Order {String(order.id).slice(0, 8)}</AppText>
        <Badge label={humanize(order.status)} variant={order.status === 'cancelled' ? 'danger' : 'info'} />
      </View>
      <AppText variant="caption" color={colors.muted}>
        {order.createdAt ? new Date(order.createdAt).toLocaleString() : 'Date unavailable'}
      </AppText>
      <View style={styles.rowBetween}>
        <AppText variant="caption" color={colors.textSecondary}>
          Payment: {humanize(order.paymentStatus)}
        </AppText>
        <AppText variant="label" color={colors.text}>
          {formatMoney(order.itemsSubtotal, order.currency)}
        </AppText>
      </View>
      {order.totalAmount == null ? (
        <AppText variant="caption" color={colors.warning}>
          Final payable amount is not confirmed.
        </AppText>
      ) : null}
    </AppPressable>
  );
}

function useCommerceError() {
  const [error, setError] = useState(null);
  return { error, setError };
}

export function CartScreen() {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [cart, setCart] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingItemId, setSavingItemId] = useState(null);
  const { error, setError } = useCommerceError();

  const loadCart = useCallback(async () => {
    if (!session?.token) {
      setLoading(false);
      setError('Sign in as a customer to view your cart.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getCommerceCartRequest(session);
      setCart(response.cart);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load your cart.');
    } finally {
      setLoading(false);
    }
  }, [session, setError]);

  useEffect(() => {
    Promise.resolve().then(loadCart);
  }, [loadCart]);

  const changeQuantity = async (item, quantity) => {
    setSavingItemId(item.id);
    setError(null);
    try {
      const response = await updateCommerceCartItemRequest(session, item.id, quantity);
      setCart(response.cart);
    } catch (requestError) {
      setError(requestError?.message || 'Could not update this quantity.');
    } finally {
      setSavingItemId(null);
    }
  };

  const removeItem = async (item) => {
    setSavingItemId(item.id);
    setError(null);
    try {
      const response = await removeCommerceCartItemRequest(session, item.id);
      setCart(response.cart);
      showToast('Item removed from cart.', 'success');
    } catch (requestError) {
      setError(requestError?.message || 'Could not remove this item.');
    } finally {
      setSavingItemId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack title="Shopping Cart" />
      {loading ? <LoadingState message="Loading your cart..." /> : error && !cart ? (
        <ErrorState message={error} onRetry={loadCart} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <InlineAlert message={error} variant="error" /> : null}
          {cart?.items?.length ? (
            <>
              {cart.seller ? (
                <CommerceCard>
                  <AppText variant="caption" color={colors.muted}>Single-shop cart</AppText>
                  <AppText variant="h4" color={colors.text}>{cart.seller.displayName}</AppText>
                </CommerceCard>
              ) : null}
              {cart.items.map((item) => (
                <CommerceCard key={item.id}>
                  <View style={styles.rowBetween}>
                    <AppText variant="h4" color={colors.text} style={styles.flex}>{item.name}</AppText>
                    <AppText variant="label" color={colors.text}>
                      {formatMoney(item.lineSubtotal, item.currency)}
                    </AppText>
                  </View>
                  {item.variantAttributes ? (
                    <AppText variant="caption" color={colors.muted}>
                      Option: {Object.values(item.variantAttributes).filter(Boolean).join(' · ') || item.sku || 'Selected variant'}
                    </AppText>
                  ) : null}
                  {!item.isAvailable ? (
                    <InlineAlert
                      message="This item is paused, unavailable, or no longer has enough stock. Remove it or update the quantity before checkout."
                      variant="warning"
                    />
                  ) : null}
                  <View style={styles.rowBetween}>
                    <View style={styles.quantityControl}>
                      <AppButton
                        disabled={item.quantity <= 1 || savingItemId === item.id}
                        onPress={() => changeQuantity(item, item.quantity - 1)}
                        size="sm"
                        title="−"
                        variant="outline"
                      />
                      <AppText variant="label" color={colors.text}>{item.quantity}</AppText>
                      <AppButton
                        disabled={savingItemId === item.id || item.quantity >= item.stockQuantity}
                        onPress={() => changeQuantity(item, item.quantity + 1)}
                        size="sm"
                        title="+"
                        variant="outline"
                      />
                    </View>
                    <AppButton
                      disabled={savingItemId === item.id}
                      onPress={() => removeItem(item)}
                      size="sm"
                      title="Remove"
                      variant="ghost"
                    />
                  </View>
                  <AppText variant="caption" color={colors.muted}>
                    {item.stockQuantity} available · {formatMoney(item.unitPrice, item.currency)} each
                  </AppText>
                </CommerceCard>
              ))}
              <CommerceCard>
                <View style={styles.rowBetween}>
                  <AppText variant="label" color={colors.text}>Items subtotal</AppText>
                  <AppText variant="h4" color={colors.text}>
                    {formatMoney(cart.itemsSubtotal, cart.currency)}
                  </AppText>
                </View>
                <AppText variant="caption" color={colors.muted}>
                  This is an estimate. Prices and stock are checked again by the server at checkout.
                </AppText>
              </CommerceCard>
              <AppButton
                disabled={cart.hasUnavailableItems}
                onPress={() => router.push('/checkout')}
                title="Continue to Checkout"
              />
            </>
          ) : (
            <EmptyState
              icon="cart-outline"
              message="Products you add from the marketplace will be kept here."
              title="Your cart is empty"
            />
          )}
          <AppButton onPress={() => router.push('/orders')} title="View My Orders" variant="outline" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

export function CheckoutScreen() {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [cart, setCart] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [addressId, setAddressId] = useState('');
  const [fulfillmentMethod, setFulfillmentMethod] = useState('delivery');
  const [pickupLocationId, setPickupLocationId] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [addressForm, setAddressForm] = useState(EMPTY_ADDRESS);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const { error, setError } = useCommerceError();
  const idempotencyKeyRef = useRef(null);

  const canDeliver = useMemo(
    () => Boolean(cart?.seller?.deliveryEnabled) &&
      (cart?.items || []).every((item) => item.deliveryOptions?.deliveryEnabled !== false),
    [cart]
  );
  const canPickup = useMemo(
    () => Boolean(cart?.seller?.pickupEnabled) &&
      (cart?.items || []).every((item) => Boolean(item.deliveryOptions?.pickupEnabled)),
    [cart]
  );

  const loadCheckout = useCallback(async () => {
    if (!session?.token) {
      setLoading(false);
      setError('Sign in as a customer to check out.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [cartResponse, addressResponse] = await Promise.all([
        getCommerceCartRequest(session),
        getCommerceAddressesRequest(session),
      ]);
      const nextCart = cartResponse.cart;
      const nextAddresses = addressResponse.addresses || [];
      setCart(nextCart);
      setAddresses(nextAddresses);
      const defaultAddress = nextAddresses.find((address) => address.isDefault) || nextAddresses[0];
      setAddressId((current) => current || defaultAddress?.id || '');
      if (defaultAddress) {
        setContactName((current) => current || defaultAddress.fullName);
        setContactPhone((current) => current || defaultAddress.phone);
      }
      setPickupLocationId((current) => current || nextCart.pickupLocations?.[0]?.id || '');
      const nextCanDeliver = Boolean(nextCart.seller?.deliveryEnabled) &&
        (nextCart.items || []).every((item) => item.deliveryOptions?.deliveryEnabled !== false);
      const nextCanPickup = Boolean(nextCart.seller?.pickupEnabled) &&
        (nextCart.items || []).every((item) => Boolean(item.deliveryOptions?.pickupEnabled));
      setFulfillmentMethod((current) => {
        if (current === 'delivery' && !nextCanDeliver && nextCanPickup) return 'pickup';
        if (current === 'pickup' && !nextCanPickup && nextCanDeliver) return 'delivery';
        return current;
      });
      if (!nextCart.items?.length) setError('Your cart is empty. Add a product before checking out.');
      if (nextCart.hasUnavailableItems) setError('Your cart contains an unavailable item. Return to the cart and update it.');
    } catch (requestError) {
      setError(requestError?.message || 'Could not load checkout details.');
    } finally {
      setLoading(false);
    }
  }, [session, setError]);

  useEffect(() => {
    Promise.resolve().then(loadCheckout);
  }, [loadCheckout]);

  const saveAddress = async () => {
    setSavingAddress(true);
    setError(null);
    try {
      const response = await createCommerceAddressRequest(session, addressForm);
      const saved = response.address;
      setAddresses((current) => [saved, ...current.filter((address) => address.id !== saved.id)]);
      setAddressId(saved.id);
      setContactName(saved.fullName);
      setContactPhone(saved.phone);
      setShowAddressForm(false);
      setAddressForm(EMPTY_ADDRESS);
      showToast('Delivery address saved.', 'success');
    } catch (requestError) {
      setError(requestError?.message || 'Could not save this address.');
    } finally {
      setSavingAddress(false);
    }
  };

  const submitOrder = async () => {
    if (!cart?.items?.length || cart.hasUnavailableItems) {
      setError('Update your cart before placing an order.');
      return;
    }
    if (fulfillmentMethod === 'delivery' && !addressId) {
      setError('Select or add a delivery address.');
      return;
    }
    if (fulfillmentMethod === 'pickup' && !pickupLocationId) {
      setError('Select an available pickup location.');
      return;
    }
    setSubmitting(true);
    setError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `checkout-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
    }
    try {
      const response = await createCommerceOrderRequest(
        session,
        {
          fulfillmentMethod,
          ...(fulfillmentMethod === 'delivery' ? { addressId } : { pickupLocationId }),
          contactName: contactName.trim(),
          contactPhone: contactPhone.trim(),
          customerNotes: customerNotes.trim(),
        },
        idempotencyKeyRef.current
      );
      showToast('Order created. Payment is still pending; no payment was taken.', 'info');
      router.replace({ pathname: '/order/[id]', params: { id: response.order.id } });
    } catch (requestError) {
      setError(requestError?.message || 'Order could not be created. Your cart has not been confirmed.');
    } finally {
      setSubmitting(false);
    }
  };

  const updateAddressForm = (key, value) => {
    setAddressForm((current) => ({ ...current, [key]: value }));
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack title="Checkout" />
      {loading ? <LoadingState message="Preparing secure checkout..." /> : error && !cart ? (
        <ErrorState message={error} onRetry={loadCheckout} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <InlineAlert message={error} variant="error" /> : null}
          <InlineAlert
            message="The server rechecks product prices and stock when you place the order. Online payment is not configured; creating this order does not mean it is paid. Unpaid reservations expire after 30 minutes."
            variant="warning"
          />
          {cart?.items?.length ? (
            <>
              <CommerceCard>
                <AppText variant="h4" color={colors.text}>Order summary</AppText>
                {cart.items.map((item) => (
                  <View key={item.id} style={styles.rowBetween}>
                    <AppText variant="caption" color={colors.textSecondary} style={styles.flex}>
                      {item.quantity} × {item.name}
                    </AppText>
                    <AppText variant="caption" color={colors.text}>
                      {formatMoney(item.lineSubtotal, item.currency)}
                    </AppText>
                  </View>
                ))}
                <View style={[styles.rowBetween, styles.summaryTotal]}>
                  <AppText variant="label" color={colors.text}>Items subtotal estimate</AppText>
                  <AppText variant="label" color={colors.text}>
                    {formatMoney(cart.itemsSubtotal, cart.currency)}
                  </AppText>
                </View>
              </CommerceCard>

              <CommerceCard>
                <AppText variant="h4" color={colors.text}>Delivery method</AppText>
                {canDeliver ? (
                  <ChoiceRow
                    active={fulfillmentMethod === 'delivery'}
                    description="Deliver to a saved address."
                    label="Delivery"
                    onPress={() => setFulfillmentMethod('delivery')}
                  />
                ) : null}
                {canPickup ? (
                  <ChoiceRow
                    active={fulfillmentMethod === 'pickup'}
                    description="Collect from this shop's active pickup location."
                    label="Store pickup"
                    onPress={() => setFulfillmentMethod('pickup')}
                  />
                ) : null}
                {!canDeliver && !canPickup ? (
                  <InlineAlert message="No delivery or pickup method is currently available for every item in this cart." variant="error" />
                ) : null}
                {fulfillmentMethod === 'delivery' ? (
                  <>
                    {addresses.map((address) => (
                      <ChoiceRow
                        key={address.id}
                        active={addressId === address.id}
                        description={`${address.addressLine1}, ${address.city}, ${address.postalCode}`}
                        label={`${address.label}${address.isDefault ? ' · Default' : ''}`}
                        onPress={() => {
                          setAddressId(address.id);
                          setContactName(address.fullName);
                          setContactPhone(address.phone);
                        }}
                      />
                    ))}
                    {showAddressForm ? (
                      <View style={styles.form}>
                        <AppInput label="Address label *" onChangeText={(value) => updateAddressForm('label', value)} value={addressForm.label} />
                        <AppInput label="Recipient name *" onChangeText={(value) => updateAddressForm('fullName', value)} value={addressForm.fullName} />
                        <AppInput keyboardType="phone-pad" label="Phone *" onChangeText={(value) => updateAddressForm('phone', value)} value={addressForm.phone} />
                        <AppInput label="Address line 1 *" onChangeText={(value) => updateAddressForm('addressLine1', value)} value={addressForm.addressLine1} />
                        <AppInput label="Address line 2" onChangeText={(value) => updateAddressForm('addressLine2', value)} value={addressForm.addressLine2} />
                        <View style={styles.twoCol}>
                          <AppInput containerStyle={styles.flex} label="City *" onChangeText={(value) => updateAddressForm('city', value)} value={addressForm.city} />
                          <AppInput containerStyle={styles.flex} label="State / region" onChangeText={(value) => updateAddressForm('state', value)} value={addressForm.state} />
                        </View>
                        <View style={styles.twoCol}>
                          <AppInput containerStyle={styles.flex} label="Postal code *" onChangeText={(value) => updateAddressForm('postalCode', value)} value={addressForm.postalCode} />
                          <AppInput containerStyle={styles.flex} label="Country *" onChangeText={(value) => updateAddressForm('country', value)} value={addressForm.country} />
                        </View>
                        <AppButton loading={savingAddress} onPress={saveAddress} title="Save Address" />
                      </View>
                    ) : (
                      <AppButton onPress={() => setShowAddressForm(true)} title="Add a delivery address" variant="outline" />
                    )}
                  </>
                ) : null}
                {fulfillmentMethod === 'pickup' ? (
                  cart.pickupLocations?.map((location) => (
                    <ChoiceRow
                      key={location.id}
                      active={pickupLocationId === location.id}
                      description={[location.address, location.city, location.state].filter(Boolean).join(', ')}
                      label={location.label}
                      onPress={() => setPickupLocationId(location.id)}
                    />
                  ))
                ) : null}
              </CommerceCard>

              <CommerceCard>
                <AppText variant="h4" color={colors.text}>Contact and notes</AppText>
                <AppInput label="Contact name *" onChangeText={setContactName} value={contactName} />
                <AppInput keyboardType="phone-pad" label="Contact phone *" onChangeText={setContactPhone} value={contactPhone} />
                <AppInput label="Order notes" maxLength={1000} multiline onChangeText={setCustomerNotes} value={customerNotes} />
              </CommerceCard>

              <AppButton
                disabled={!cart.items.length || cart.hasUnavailableItems || (!canDeliver && !canPickup)}
                loading={submitting}
                onPress={submitOrder}
                title="Create Order · Payment Pending"
              />
              <AppText variant="caption" color={colors.muted} style={styles.centered}>
                Final payable amount and payment confirmation are unavailable until a payment provider is integrated.
              </AppText>
            </>
          ) : (
            <EmptyState icon="cart-outline" message="Return to the marketplace and add an available product." title="Nothing to check out" />
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function OrdersList({ audience }) {
  const { session } = useAuth();
  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const { error, setError } = useCommerceError();
  const business = audience === 'business';

  const loadOrders = useCallback(async () => {
    if (!session?.token) {
      setLoading(false);
      setError('Sign in to view orders.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = business
        ? await getBusinessOrdersRequest(session, { page: 1, limit: 20 })
        : await getCommerceOrdersRequest(session, { page: 1, limit: 20 });
      setOrders(response.orders || []);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, [business, session, setError]);

  useEffect(() => {
    Promise.resolve().then(loadOrders);
  }, [loadOrders]);

  const loadMore = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = business
        ? await getBusinessOrdersRequest(session, { page: pagination.page + 1, limit: pagination.limit })
        : await getCommerceOrdersRequest(session, { page: pagination.page + 1, limit: pagination.limit });
      setOrders((current) => [...current, ...(response.orders || [])]);
      setPagination(response.pagination || null);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load more orders.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader
        onBack={() => router.back()}
        showBack
        title={business ? 'Customer Orders' : 'My Orders'}
      />
      {loading ? <LoadingState message="Loading orders..." /> : error && !orders.length ? (
        <ErrorState message={error} onRetry={loadOrders} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <InlineAlert message={error} variant="error" /> : null}
          {orders.map((order) => (
            <OrderSummaryCard
              key={order.id}
              onPress={() => router.push({
                pathname: '/order/[id]',
                params: { id: order.id, ...(business ? { view: 'business' } : {}) },
              })}
              order={order}
            />
          ))}
          {!orders.length ? (
            <EmptyState
              icon="package-variant"
              message={business ? 'Orders containing your products will appear here.' : 'Orders you create will appear here with their payment and fulfilment status.'}
              title={business ? 'No customer orders' : 'No orders yet'}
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

export function OrdersScreen() {
  return <OrdersList audience="customer" />;
}

export function BusinessOrdersScreen() {
  return <OrdersList audience="business" />;
}

const BUSINESS_ACTIONS = {
  confirmed: [{ action: 'start_processing', title: 'Start processing' }],
  processing: [
    { action: 'ready_for_pickup', title: 'Ready for pickup', method: 'pickup' },
    { action: 'mark_shipped', title: 'Mark as shipped', method: 'delivery' },
  ],
  ready_for_pickup: [{ action: 'mark_delivered', title: 'Mark as collected' }],
  shipped: [{ action: 'mark_delivered', title: 'Mark as delivered' }],
  return_requested: [
    { action: 'accept_return', title: 'Accept return' },
    { action: 'decline_return', title: 'Decline return', variant: 'outline' },
  ],
};

export function OrderDetailScreen() {
  const params = useLocalSearchParams();
  const orderId = Array.isArray(params.id) ? params.id[0] : params.id;
  const requestedView = Array.isArray(params.view) ? params.view[0] : params.view;
  const businessView = requestedView === 'business';
  const { session } = useAuth();
  const { showToast } = useToast();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingAction, setSavingAction] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [reason, setReason] = useState('');
  const { error, setError } = useCommerceError();

  const loadOrder = useCallback(async () => {
    if (!session?.token || !orderId) {
      setLoading(false);
      setError('Sign in and select a valid order to continue.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getCommerceOrderDetailRequest(session, String(orderId));
      setOrder(response.order);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load this order.');
    } finally {
      setLoading(false);
    }
  }, [orderId, session, setError]);

  useEffect(() => {
    Promise.resolve().then(loadOrder);
  }, [loadOrder]);

  const runAction = async (action, restockReturnedItems = false) => {
    setSavingAction(true);
    setActionError(null);
    try {
      const payload = {
        action,
        reason: reason.trim() || undefined,
        ...(action === 'accept_return' ? { restockReturnedItems } : {}),
      };
      const response = businessView
        ? await updateBusinessOrderRequest(session, String(orderId), payload)
        : await updateCommerceOrderRequest(session, String(orderId), payload);
      setOrder(response.order);
      setReason('');
      showToast('Order status updated.', 'success');
    } catch (requestError) {
      setActionError(requestError?.message || 'Could not update this order.');
    } finally {
      setSavingAction(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Order Details" />
        <LoadingState message="Loading order details..." />
      </SafeAreaView>
    );
  }
  if (error || !order) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={() => router.back()} showBack title="Order Details" />
        <ErrorState message={error || 'Order was not found.'} onRetry={loadOrder} />
      </SafeAreaView>
    );
  }

  const businessActions = order.paymentStatus === 'paid'
    ? (BUSINESS_ACTIONS[order.status] || []).filter((item) =>
      !item.method || item.method === order.fulfillmentMethod
    )
    : [];
  const canCancel = !businessView && order.status === 'pending_payment' && order.paymentStatus !== 'paid';
  const canRequestReturn = !businessView && order.status === 'delivered';

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader onBack={() => router.back()} showBack title="Order Details" />
      <ScrollView contentContainerStyle={styles.content}>
        {actionError ? <InlineAlert message={actionError} variant="error" /> : null}
        <CommerceCard>
          <View style={styles.rowBetween}>
            <AppText variant="h4" color={colors.text}>Order {String(order.id).slice(0, 8)}</AppText>
            <Badge label={humanize(order.status)} variant={order.status === 'cancelled' ? 'danger' : 'info'} />
          </View>
          <AppText variant="caption" color={colors.muted}>
            Placed {order.createdAt ? new Date(order.createdAt).toLocaleString() : 'date unavailable'}
          </AppText>
          <AppText variant="label" color={colors.textSecondary}>
            Payment: {humanize(order.paymentStatus)}
          </AppText>
          {order.reservationExpiresAt && order.status === 'pending_payment' ? (
            <AppText variant="caption" color={colors.warning}>
              Unpaid stock reservation expires {new Date(order.reservationExpiresAt).toLocaleString()}.
            </AppText>
          ) : null}
          <InlineAlert
            message={order.paymentStatus === 'paid'
              ? 'Payment was confirmed by the payment provider.'
              : 'No payment has been confirmed. Payment will only be marked successful after a verified provider event.'}
            variant={order.paymentStatus === 'paid' ? 'success' : 'warning'}
          />
          <MessageInteractionButton contextType="order" contextId={order.id} />
        </CommerceCard>

        <CommerceCard>
          <AppText variant="h4" color={colors.text}>Items</AppText>
          {(order.items || []).map((item, index) => (
            <View key={`${item.sku || item.name}-${index}`} style={styles.itemRow}>
              <View style={styles.flex}>
                <AppText variant="label" color={colors.text}>{item.name}</AppText>
                {item.variant?.attributes ? (
                  <AppText variant="caption" color={colors.muted}>
                    {Object.values(item.variant.attributes).filter(Boolean).join(' · ')}
                  </AppText>
                ) : null}
                <AppText variant="caption" color={colors.muted}>
                  Qty {item.quantity} · {formatMoney(item.unitPrice, item.currency)} each
                </AppText>
              </View>
              <AppText variant="label" color={colors.text}>{formatMoney(item.lineTotal, item.currency)}</AppText>
            </View>
          ))}
          <View style={styles.rowBetween}>
            <AppText variant="label" color={colors.text}>Items subtotal</AppText>
            <AppText variant="label" color={colors.text}>
              {formatMoney(order.itemsSubtotal, order.currency)}
            </AppText>
          </View>
          {order.shippingEstimate == null ? (
            <AppText variant="caption" color={colors.warning}>Shipping estimate unavailable.</AppText>
          ) : (
            <AppText variant="caption" color={colors.muted}>
              Shipping estimate (not final): {formatMoney(order.shippingEstimate, order.currency)}
            </AppText>
          )}
          <AppText variant="caption" color={colors.warning}>
            {order.totalAmount == null
              ? 'Final total is not confirmed; tax and payment provider configuration are pending.'
              : `Confirmed total: ${formatMoney(order.totalAmount, order.currency)}`}
          </AppText>
        </CommerceCard>

        <CommerceCard>
          <AppText variant="h4" color={colors.text}>Fulfilment</AppText>
          <AppText variant="body" color={colors.textSecondary}>
            {humanize(order.fulfillmentMethod)}
          </AppText>
          {order.sellerName ? <AppText variant="caption" color={colors.muted}>Shop: {order.sellerName}</AppText> : null}
          {order.fulfillmentMethod === 'delivery' && order.address ? (
            <View style={styles.addressBlock}>
              <AppText variant="label" color={colors.text}>{order.address.fullName}</AppText>
              <AppText variant="caption" color={colors.textSecondary}>{order.address.phone}</AppText>
              <AppText variant="caption" color={colors.textSecondary}>
                {[order.address.addressLine1, order.address.addressLine2, order.address.city,
                  order.address.state, order.address.postalCode, order.address.country]
                  .filter(Boolean).join(', ')}
              </AppText>
            </View>
          ) : null}
          {order.pickupLocation ? (
            <AppText variant="caption" color={colors.textSecondary}>
              {order.pickupLocation.label}: {[order.pickupLocation.address, order.pickupLocation.city, order.pickupLocation.state]
                .filter(Boolean).join(', ')}
            </AppText>
          ) : null}
          <AppText variant="caption" color={colors.textSecondary}>
            Contact: {order.contactName} · {order.contactPhone}
          </AppText>
          {order.customerNotes ? <AppText variant="caption" color={colors.textSecondary}>Note: {order.customerNotes}</AppText> : null}
        </CommerceCard>

        <CommerceCard>
          <AppText variant="h4" color={colors.text}>Status history</AppText>
          {(order.history || []).map((entry, index) => (
            <View key={`${entry.toStatus}-${entry.createdAt}-${index}`} style={styles.historyRow}>
              <View style={styles.historyMark} />
              <View style={styles.flex}>
                <AppText variant="label" color={colors.text}>{humanize(entry.toStatus)}</AppText>
                <AppText variant="caption" color={colors.muted}>
                  {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}
                </AppText>
                {entry.reason ? <AppText variant="caption" color={colors.textSecondary}>{entry.reason}</AppText> : null}
              </View>
            </View>
          ))}
        </CommerceCard>

        {(canCancel || canRequestReturn || businessActions.length > 0) ? (
          <CommerceCard>
            <AppText variant="h4" color={colors.text}>{businessView ? 'Fulfilment actions' : 'Order actions'}</AppText>
            {businessActions.length || canRequestReturn ? (
              <AppInput
                label="Optional reason or update"
                maxLength={500}
                multiline
                onChangeText={setReason}
                value={reason}
              />
            ) : null}
            {canCancel ? (
              <AppButton
                loading={savingAction}
                onPress={() => runAction('cancel')}
                title="Cancel unpaid order"
                variant="outline"
              />
            ) : null}
            {canRequestReturn ? (
              <AppButton
                loading={savingAction}
                onPress={() => runAction('request_return')}
                title="Request a return"
                variant="outline"
              />
            ) : null}
            {businessActions.map((item) => (
              <AppButton
                key={item.action}
                loading={savingAction}
                onPress={() => runAction(item.action)}
                title={item.title}
                variant={item.variant || 'secondary'}
              />
            ))}
            {businessView && order.status === 'return_requested' ? (
              <AppText variant="caption" color={colors.muted}>
                Accepting a return does not restock items automatically. Inspect returned goods and update inventory separately.
              </AppText>
            ) : null}
          </CommerceCard>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 680,
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  quantityControl: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  choiceActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceCopy: { flex: 1, gap: spacing.xxs },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { borderColor: colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  orderCard: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  summaryTotal: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  form: { gap: spacing.sm },
  twoCol: { flexDirection: 'row', gap: spacing.sm },
  centered: { textAlign: 'center' },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  addressBlock: { gap: spacing.xxs },
  historyRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  historyMark: { width: 9, height: 9, borderRadius: 5, marginTop: spacing.xs, backgroundColor: colors.primary },
});
