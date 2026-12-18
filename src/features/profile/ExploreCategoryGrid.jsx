import { useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AppIcon, AppPressable, AppText, InlineAlert, LoadingState } from '../../components/ui';
import { DashboardSection } from './DashboardUi';
import { categoryIconFor } from './categoryIcons';
import { colors, radii, shadows, spacing } from '../../theme/tokens';

const PER_PAGE = 8; // 4 columns × 2 rows

/**
 * Category picker used at the top of every customer Explore area. Shows the
 * area's categories as white rounded tiles with 3D icons, paged two rows at a
 * time (4 per row). Tapping a tile filters the listings below; the active tile
 * gets a green border and a small check badge.
 */
export default function ExploreCategoryGrid({
  title,
  subtitle = 'Tap a category to filter listings',
  categories = [],
  selectedKey = '',
  getKey = (category) => category.id,
  onSelect,
  onClear,
  loading = false,
  error = null,
}) {
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const [pageWidth, setPageWidth] = useState(0);
  const [page, setPage] = useState(0);

  const pages = useMemo(() => {
    const out = [];
    for (let index = 0; index < categories.length; index += PER_PAGE) {
      out.push(categories.slice(index, index + PER_PAGE));
    }
    return out;
  }, [categories]);

  const hasSelection = Boolean(
    selectedKey !== '' &&
      selectedKey !== null &&
      selectedKey !== undefined &&
      categories.some((category) => String(getKey(category)) === String(selectedKey))
  );

  if (!loading && !error && !categories.length) return null;

  return (
    <DashboardSection
      actionLabel={hasSelection ? 'Show all' : undefined}
      onAction={hasSelection ? onClear : undefined}
      subtitle={subtitle}
      title={title}
    >
      {loading ? <LoadingState message="Loading categories..." /> : null}
      {error ? <InlineAlert message={error} variant="error" /> : null}
      {categories.length ? (
        <View>
          <View onLayout={(event) => setPageWidth(event.nativeEvent.layout.width)}>
            <ScrollView
              horizontal
              pagingEnabled
              decelerationRate="fast"
              snapToInterval={pageWidth || undefined}
              scrollEventThrottle={16}
              showsHorizontalScrollIndicator={false}
              onScroll={(event) => {
                if (!pageWidth) return;
                const nextPage = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
                setPage(Math.max(0, Math.min(nextPage, Math.max(pages.length - 1, 0))));
              }}
            >
              {pages.map((items, pageIndex) => (
                <View
                  key={`explore-category-page-${pageIndex}`}
                  style={[styles.grid, pageWidth ? { width: pageWidth } : null]}
                >
                  {items.map((category) => {
                    const key = String(getKey(category));
                    const active = hasSelection && key === String(selectedKey);
                    return (
                      <AppPressable
                        key={`explore-category-${key}`}
                        accessibilityLabel={category.name}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => onSelect?.(category)}
                        scaleTo={0.95}
                        style={[
                          styles.tile,
                          compact && styles.tileCompact,
                          active && styles.tileActive,
                        ]}
                      >
                        <View
                          style={[
                            styles.iconWrap,
                            compact && styles.iconWrapCompact,
                            active && styles.iconWrapActive,
                          ]}
                        >
                          <Image
                            accessibilityIgnoresInvertColors
                            fadeDuration={0}
                            resizeMode="contain"
                            source={categoryIconFor(category)}
                            style={[styles.icon, compact && styles.iconCompact]}
                          />
                          {active ? (
                            <View style={styles.checkBadge}>
                              <AppIcon color={colors.inverse} name="check" size={10} />
                            </View>
                          ) : null}
                        </View>
                        <AppText
                          color={active ? colors.primary : colors.text}
                          numberOfLines={3}
                          style={[styles.label, compact && styles.labelCompact]}
                          variant="caption"
                        >
                          {category.name}
                        </AppText>
                      </AppPressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
          {pages.length > 1 ? (
            <View style={styles.dots}>
              {pages.map((_, index) => (
                <View
                  key={`explore-category-dot-${index}`}
                  style={[styles.dot, index === page && styles.dotActive]}
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </DashboardSection>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: spacing.xs,
  },
  tile: {
    width: '22%',
    flexGrow: 1,
    maxWidth: '23.5%',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.sm + 2,
    paddingBottom: spacing.sm + 4,
    paddingHorizontal: 2,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  tileCompact: {
    paddingHorizontal: 1,
  },
  tileActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: '#F2F6F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapCompact: {
    width: 42,
    height: 42,
  },
  iconWrapActive: {
    backgroundColor: colors.surface,
  },
  icon: {
    width: 35,
    height: 35,
  },
  iconCompact: {
    width: 30,
    height: 30,
  },
  checkBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 18,
    height: 18,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  label: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  labelCompact: {
    fontSize: 9,
    lineHeight: 12,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.sm,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.borderStrong,
  },
  dotActive: {
    width: 18,
    backgroundColor: colors.primary,
  },
});
