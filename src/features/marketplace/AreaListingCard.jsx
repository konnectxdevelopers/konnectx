import { useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { AppIcon, AppPressable, AppText, Badge } from '../../components/ui';
import { categoryIconFor } from '../profile/categoryIcons';
import { colors, radii, shadows, spacing } from '../../theme/tokens';
import { listingModelFor } from './HomeListingCard';

// Soft pastel backdrops behind the photo / icon, keyed by marketplace area.
const AREA_BACKDROPS = {
  services: '#E6F4EC',
  products: '#F7EEE2',
  professionals: '#EDEFFB',
  jobs: '#E6F3EE',
  projects: '#FBF0E0',
  businesses: '#E8F2FA',
};

/**
 * Compact vertical card used by the customer home "area" rails (Shopping,
 * Professionals, Jobs, Projects, Businesses): rounded image tile on top,
 * type pill, then title, provider line, price/rating and location underneath.
 * Listings without a usable photo get a pastel tile with a 3D category icon.
 */
export default function AreaListingCard({ item, type, onPress, style }) {
  const model = useMemo(() => listingModelFor({ item, type }), [item, type]);
  const candidateKey = model.images.join('|');
  const [imageState, setImageState] = useState({ key: candidateKey, index: 0 });
  if (imageState.key !== candidateKey) {
    setImageState({ key: candidateKey, index: 0 });
  }
  const imageIndex = imageState.key === candidateKey ? imageState.index : 0;
  const imageUri = model.images[imageIndex] || null;
  const backdrop = AREA_BACKDROPS[model.section] || '#EEF4F0';

  return (
    <AppPressable
      accessibilityLabel={model.title}
      accessibilityRole="button"
      onPress={onPress}
      scaleTo={0.97}
      style={[styles.card, style]}
    >
      <View style={[styles.media, { backgroundColor: backdrop }]}>
        {imageUri ? (
          <Image
            accessibilityLabel={`${model.title} image`}
            onError={() => setImageState({ key: candidateKey, index: imageIndex + 1 })}
            resizeMode="cover"
            source={{ uri: imageUri }}
            style={styles.image}
          />
        ) : (
          <Image
            accessibilityIgnoresInvertColors
            fadeDuration={0}
            resizeMode="contain"
            source={categoryIconFor({ name: model.iconKey })}
            style={styles.icon}
          />
        )}
        <View style={styles.badgeOverlay}>
          <Badge label={model.label} size="sm" tone="dark" />
        </View>
      </View>

      <View style={styles.body}>
        <AppText color={colors.text} numberOfLines={2} style={styles.title} variant="bodyStrong">
          {model.title}
        </AppText>
        {model.subtitle ? (
          <AppText color={colors.muted} numberOfLines={1} variant="micro">
            {model.subtitle}
          </AppText>
        ) : (
          <View style={styles.subtitleSpacer} />
        )}

        {model.price ? (
          <View style={styles.priceRow}>
            <AppText
              color={colors.primary}
              numberOfLines={1}
              style={styles.price}
              variant="label"
            >
              {model.price}
            </AppText>
            {model.rating ? (
              <View style={styles.rating}>
                <AppIcon color={colors.star} name="star" size={11} />
                <AppText color={colors.textSecondary} numberOfLines={1} variant="micro">
                  {model.rating}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.locationRow}>
          {model.location ? (
            <View style={styles.locationMeta}>
              <AppIcon color={colors.muted} name="map-marker-outline" size={11} />
              <AppText
                color={colors.muted}
                numberOfLines={1}
                style={styles.locationText}
                variant="micro"
              >
                {model.location}
              </AppText>
            </View>
          ) : (
            <View style={styles.locationSpacer} />
          )}
          {!model.price && model.rating ? (
            <View style={styles.rating}>
              <AppIcon color={colors.star} name="star" size={11} />
              <AppText color={colors.textSecondary} numberOfLines={1} variant="micro">
                {model.rating}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 148,
  },
  media: {
    width: '100%',
    height: 98,
    borderRadius: radii.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  icon: {
    width: 48,
    height: 48,
  },
  badgeOverlay: {
    position: 'absolute',
    top: 6,
    left: 6,
  },
  body: {
    paddingTop: 7,
    paddingHorizontal: 2,
    gap: 2,
  },
  title: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
  },
  subtitleSpacer: {
    height: 14,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    minHeight: 18,
    marginTop: 1,
  },
  price: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    minHeight: 14,
  },
  locationMeta: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  locationSpacer: {
    flex: 1,
  },
  locationText: {
    flex: 1,
    minWidth: 0,
  },
});
