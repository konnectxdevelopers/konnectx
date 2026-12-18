import { useMemo, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';
import { AppIcon, AppPressable, AppText, Badge } from '../../components/ui';
import { categoryIconFor } from '../profile/categoryIcons';
import { API_BASE_URL } from '../../services/api/apiClient';
import { colors, radii, shadows, spacing } from '../../theme/tokens';

const SECTION_BY_TYPE = {
  service: 'services',
  services: 'services',
  product: 'products',
  products: 'products',
  professional: 'professionals',
  professional_profile: 'professionals',
  professionals: 'professionals',
  job: 'jobs',
  jobs: 'jobs',
  project: 'projects',
  freelance_project: 'projects',
  projects: 'projects',
  business: 'businesses',
  business_profile: 'businesses',
  businesses: 'businesses',
};

const SECTION_LABELS = {
  services: 'Service',
  products: 'Product',
  professionals: 'Professional',
  jobs: 'Job',
  projects: 'Project',
  businesses: 'Business',
};

function money(value, currency = 'INR') {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const formatted = amount.toLocaleString('en-IN');
  if (!currency || currency === 'INR') return `₹${formatted}`;
  return `${currency} ${formatted}`;
}

function absoluteImageUrl(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  if (!url) return null;
  if (/^(https?:|file:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith('/') && API_BASE_URL) return `${API_BASE_URL}${url}`;
  return url;
}

/**
 * Collects every image URL a listing exposes, best first. Card renders the
 * first one that loads, so a single broken media entry no longer hides a
 * perfectly valid photo behind the icon fallback.
 */
function imageCandidates(item) {
  const urls = [];
  const push = (value) => {
    const url = absoluteImageUrl(value);
    if (url && !urls.includes(url)) urls.push(url);
  };

  if (typeof item.coverImage === 'string') push(item.coverImage);
  push(item.coverImage?.url);
  push(item.coverImage?.previewUri);
  push(item.imageUrl);
  push(item.thumbnailUrl);
  push(item.profileImageUrl);

  for (const entry of item.media || []) {
    if (entry.mediaType !== 'image' && entry.mediaType !== 'cover') continue;
    push(entry.url);
    push(entry.previewUri);
    push(entry.thumbnailUrl);
  }

  for (const image of item.images || []) {
    push(typeof image === 'string' ? image : image?.url || image?.previewUri);
  }

  return urls;
}

function locationText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return [value.area, value.city, value.state, value.country].filter(Boolean).join(', ');
}

function itemLocation(item, details) {
  return (
    locationText(item.location || details.location) ||
    [item.city || details.city, item.state || details.state].filter(Boolean).join(', ')
  );
}

function servicePriceLabel({ price, pricingType, currency }) {
  if (price === null || price === undefined || price === '') {
    if (pricingType === 'quote_required') return 'Quote required';
    return pricingType === 'negotiable' ? 'Negotiable' : 'Contact for price';
  }
  const amount = money(price, currency || 'INR');
  if (!amount) return 'Contact for price';
  return pricingType === 'starting_from' ? `From ${amount}` : amount;
}

function ratingLabel(value, reviewCount) {
  const rating = Number(value);
  if (!Number.isFinite(rating) || rating <= 0) return null;
  const count = Number(reviewCount);
  return count > 0 ? `${rating.toFixed(1)} (${count})` : rating.toFixed(1);
}

function rangeLabel(minValue, maxValue, currency) {
  const cur = !currency || currency === 'INR' ? '₹' : `${currency} `;
  const min = Number(minValue);
  const max = Number(maxValue);
  const hasMin = minValue !== null && minValue !== undefined && minValue !== '' && Number.isFinite(min);
  const hasMax = maxValue !== null && maxValue !== undefined && maxValue !== '' && Number.isFinite(max);
  if (hasMin && hasMax) {
    return `${cur}${min.toLocaleString('en-IN')}–${max.toLocaleString('en-IN')}`;
  }
  if (hasMin) return `From ${cur}${min.toLocaleString('en-IN')}`;
  if (hasMax) return `Up to ${cur}${max.toLocaleString('en-IN')}`;
  return null;
}

function fromService(service) {
  const primaryLocation = service.locations?.[0];
  const location = primaryLocation
    ? locationText(primaryLocation)
    : service.deliveryMethod === 'online' || service.deliveryMethod === 'remote'
      ? 'Online'
      : '';
  const provider = service.businessName || service.providerName || 'Service provider';
  const category = service.categoryName || '';
  return {
    section: 'services',
    label: SECTION_LABELS.services,
    images: imageCandidates(service),
    iconKey: category || service.title,
    title: service.title || 'Service',
    subtitle: [provider, category].filter(Boolean).join(' · '),
    price: servicePriceLabel(service),
    rating: ratingLabel(service.ratingAvg, service.reviewCount),
    location,
    verified: Boolean(service.providerVerified),
  };
}

function fromItem(item, type) {
  const section = SECTION_BY_TYPE[type || item.listingType] || 'businesses';
  const details = item.details || {};
  const owner = item.owner || {};
  const title =
    item.title ||
    item.name ||
    item.fullName ||
    owner.businessName ||
    owner.displayName ||
    'Marketplace listing';
  const category =
    item.categoryName ||
    details.categoryName ||
    item.category ||
    details.primaryCategory ||
    details.category ||
    details.industry ||
    item.industry ||
    '';
  const location = itemLocation(item, details);
  const ownerName =
    owner.businessName ||
    owner.displayName ||
    item.employerName ||
    item.clientName ||
    item.businessName ||
    item.sellerName ||
    item.shop?.storeDisplayName ||
    details.brand ||
    details.companyName ||
    '';
  const verified = Boolean(owner.verified || details.providerVerified || item.providerVerified);
  const rating = ratingLabel(
    item.ratingAvg ?? details.ratingAvg,
    item.reviewCount ?? details.reviewCount
  );

  let price = null;
  let subtitle = '';
  let metaLocation = location;

  if (section === 'services') {
    const serviceLocations = details.locations || item.locations;
    const primaryLocation = Array.isArray(serviceLocations) ? serviceLocations[0] : null;
    metaLocation = locationText(primaryLocation) || location;
    price = servicePriceLabel({
      price: details.price ?? item.price,
      pricingType: details.pricingType ?? item.pricingType,
      currency: details.currency ?? item.currency,
    });
    subtitle = [ownerName || details.businessName || details.providerName, category]
      .filter(Boolean)
      .join(' · ');
  } else if (section === 'products') {
    const productPrice = item.price ?? details.price;
    price = productPrice === null || productPrice === undefined || productPrice === ''
      ? null
      : money(productPrice, item.currency || details.currency || 'INR');
    subtitle = [ownerName, category].filter(Boolean).join(' · ');
  } else if (section === 'jobs') {
    if (item.salaryUndisclosed || details.salaryUndisclosed) {
      price = 'Salary undisclosed';
    } else {
      price = rangeLabel(
        item.salaryMin ?? details.salaryMin,
        item.salaryMax ?? details.salaryMax,
        item.currency || details.currency || 'INR'
      );
    }
    const jobMeta = [
      item.employmentType || details.employmentType,
      item.workMode || details.workMode,
    ]
      .filter(Boolean)
      .join(' · ');
    subtitle = [ownerName || item.companyName, jobMeta].filter(Boolean).join(' · ');
  } else if (section === 'projects') {
    const budgetMin = item.budgetMin ?? details.budgetMin;
    const budgetMax = item.budgetMax ?? details.budgetMax;
    const budget = item.budget ?? details.budget;
    price =
      rangeLabel(budgetMin, budgetMax, item.currency || details.currency || 'INR') ||
      (budget !== null && budget !== undefined && budget !== ''
        ? money(budget, item.currency || details.currency || 'INR')
        : null) ||
      (item.budgetType === 'negotiable' || details.budgetType === 'negotiable'
        ? 'Negotiable'
        : null);
    const projectMeta = [item.category || details.category, item.workMode || details.workMode]
      .filter(Boolean)
      .join(' · ');
    subtitle = [ownerName || item.clientName, projectMeta].filter(Boolean).join(' · ');
  } else if (section === 'professionals') {
    const experience = item.experienceYears ?? details.experienceYears;
    const experienceLabel =
      experience !== null && experience !== undefined && experience !== ''
        ? `${experience} yrs experience`
        : null;
    subtitle = [category, experienceLabel].filter(Boolean).join(' · ');
  } else {
    subtitle = category || ownerName;
  }

  return {
    section,
    label: SECTION_LABELS[section],
    images: imageCandidates(item),
    iconKey: category || title,
    title,
    subtitle,
    price,
    rating: section === 'jobs' || section === 'projects' ? null : rating,
    location: metaLocation,
    verified,
  };
}

export function listingModelFor({ item, service, type }) {
  return service ? fromService(service) : fromItem(item || {}, type);
}

/**
 * Horizontal list-row card used in the customer home sections ("Available
 * Services", "Recently Published", "Recommended for You"): thumbnail on the
 * left, type + price on top, title, provider line, rating and location.
 * When a listing has no photo we show a mint tile with a matching 3D category
 * icon instead of a mismatched stock photo.
 */
export default function HomeListingCard({ item, service, type, onPress, style }) {
  const model = useMemo(
    () => listingModelFor({ item, service, type }),
    [item, service, type]
  );
  const candidateKey = model.images.join('|');
  const [imageState, setImageState] = useState({ key: candidateKey, index: 0 });
  // Reused cards (e.g. after data refresh) restart from the first candidate.
  if (imageState.key !== candidateKey) {
    setImageState({ key: candidateKey, index: 0 });
  }
  const imageIndex = imageState.key === candidateKey ? imageState.index : 0;
  const imageUri = model.images[imageIndex] || null;

  return (
    <AppPressable
      accessibilityLabel={model.title}
      accessibilityRole="button"
      onPress={onPress}
      scaleTo={0.985}
      style={[styles.card, style]}
    >
      {imageUri ? (
        <Image
          accessibilityLabel={`${model.title} image`}
          onError={() => setImageState({ key: candidateKey, index: imageIndex + 1 })}
          resizeMode="cover"
          source={{ uri: imageUri }}
          style={styles.thumb}
        />
      ) : (
        <LinearGradient colors={['#EAF6F0', '#D6F2E4']} style={styles.thumb}>
          <Image
            accessibilityIgnoresInvertColors
            fadeDuration={0}
            resizeMode="contain"
            source={categoryIconFor({ name: model.iconKey })}
            style={styles.thumbIcon}
          />
        </LinearGradient>
      )}

      <View style={styles.body}>
        <View style={styles.topRow}>
          <Badge label={model.label} size="sm" tone="primary" />
          {model.price ? (
            <AppText
              color={colors.primary}
              numberOfLines={1}
              style={styles.price}
              variant="label"
            >
              {model.price}
            </AppText>
          ) : null}
        </View>

        <View style={styles.titleRow}>
          <AppText numberOfLines={2} style={styles.title} variant="bodyStrong">
            {model.title}
          </AppText>
          {model.verified ? (
            <AppIcon color={colors.success} name="check-decagram" size={15} />
          ) : null}
        </View>

        {model.subtitle ? (
          <AppText color={colors.muted} numberOfLines={1} variant="caption">
            {model.subtitle}
          </AppText>
        ) : null}

        <View style={styles.metaRow}>
          {model.rating ? (
            <View style={styles.metaItem}>
              <AppIcon color={colors.star} name="star" size={12} />
              <AppText color={colors.textSecondary} numberOfLines={1} variant="micro">
                {model.rating}
              </AppText>
            </View>
          ) : null}
          {model.location ? (
            <View style={[styles.metaItem, styles.locationItem]}>
              <AppIcon color={colors.muted} name="map-marker-outline" size={12} />
              <AppText
                color={colors.muted}
                numberOfLines={1}
                style={styles.locationText}
                variant="micro"
              >
                {model.location}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>

      <AppIcon color={colors.borderStrong} name="chevron-right" size={18} />
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 300,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    padding: spacing.sm + 2,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  thumb: {
    width: 86,
    height: 86,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbIcon: {
    width: 44,
    height: 44,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  price: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
    minHeight: 16,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  locationItem: {
    flex: 1,
    minWidth: 0,
  },
  locationText: {
    flex: 1,
    minWidth: 0,
  },
});
