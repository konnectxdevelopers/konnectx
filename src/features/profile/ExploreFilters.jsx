import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { AppButton, AppIcon, AppPressable, AppText } from '../../components/ui';
import { colors, radii, shadows, spacing } from '../../theme/tokens';
import { discoveryIconFor } from './discoveryIcons';

/**
 * Compact, collapsible filter panel used at the top of every Explore area.
 * The toolbar is always visible; tapping it reveals the grouped filters so
 * the listings stay close to the top of the screen.
 */
export function ExploreFilterPanel({
  open,
  onToggle,
  activeCount = 0,
  onClear,
  onApply,
  applyLabel = 'Apply filters',
  resetLabel = 'Reset',
  children,
}) {
  const hasActive = activeCount > 0;

  return (
    <View style={styles.panelWrap}>
      <View style={styles.toolbar}>
        <AppPressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={onToggle}
          scaleTo={0.97}
          style={[styles.filterButton, hasActive && styles.filterButtonActive]}
        >
          <AppIcon
            color={hasActive ? colors.inverse : colors.primary}
            name="tune-variant"
            size={17}
          />
          <AppText
            color={hasActive ? colors.inverse : colors.primary}
            style={styles.filterButtonLabel}
            variant="label"
          >
            Filters
          </AppText>
          {hasActive ? (
            <View style={styles.countBadge}>
              <AppText color={colors.primary} style={styles.countText} variant="micro">
                {activeCount}
              </AppText>
            </View>
          ) : null}
          <AppIcon
            color={hasActive ? colors.inverse : colors.primary}
            name={open ? 'chevron-up' : 'chevron-down'}
            size={18}
          />
        </AppPressable>

        {hasActive && onClear ? (
          <AppPressable
            accessibilityRole="button"
            onPress={onClear}
            scaleTo={0.96}
            style={styles.clearAll}
          >
            <AppIcon color={colors.primary} name="close-circle-outline" size={15} />
            <AppText color={colors.primary} style={styles.clearAllLabel} variant="caption">
              Clear all
            </AppText>
          </AppPressable>
        ) : null}
      </View>

      {open ? (
        <View style={styles.panel}>
          <View style={styles.panelBody}>{children}</View>
          {onApply || onClear ? (
            <View style={styles.panelFooter}>
              {onClear ? (
                <AppButton
                  containerStyle={styles.footerButton}
                  onPress={onClear}
                  size="sm"
                  title={resetLabel}
                  variant="outline"
                />
              ) : null}
              {onApply ? (
                <AppButton
                  containerStyle={styles.footerButton}
                  onPress={onApply}
                  size="sm"
                  title={applyLabel}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** A labelled block inside the filter panel (e.g. "Work mode", "Budget"). */
export function FilterGroup({ label, hint, children, style }) {
  return (
    <View style={[styles.group, style]}>
      {label || hint ? (
        <View style={styles.groupHeader}>
          {label ? (
            <AppText color={colors.textSecondary} style={styles.groupLabel} variant="caption">
              {label}
            </AppText>
          ) : null}
          {hint ? (
            <AppText color={colors.subtle} style={styles.groupHint} variant="micro">
              {hint}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Single selectable pill used by FilterChips and standalone toggles. */
export function FilterChoice({ label, selected = false, onPress, icon = 'check' }) {
  return (
    <AppPressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      scaleTo={0.95}
      style={[styles.chip, selected && styles.chipActive]}
    >
      {selected && icon ? (
        <AppIcon color={colors.inverse} name={icon} size={13} />
      ) : null}
      <AppText
        color={selected ? colors.inverse : colors.textSecondary}
        numberOfLines={1}
        style={styles.chipLabel}
        variant="caption"
      >
        {label}
      </AppText>
    </AppPressable>
  );
}

/**
 * Horizontal (or wrapped) set of filter pills.
 * options: [{ value, label }]
 */
export function FilterChips({ options, value, onChange, wrap = false }) {
  const items = options.map((option) => (
    <FilterChoice
      key={String(option.value)}
      label={option.label}
      onPress={() => onChange(option.value)}
      selected={value === option.value}
    />
  ));

  if (wrap) return <View style={styles.wrap}>{items}</View>;

  return (
    <ScrollView
      contentContainerStyle={styles.rail}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {items}
    </ScrollView>
  );
}

/** Area tabs shown at the top of Explore, each with its 3D icon. */
export function ExploreAreaSwitcher({ sections, value, onChange }) {
  return (
    <ScrollView
      contentContainerStyle={styles.areaRail}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {sections.map((section) => {
        const active = value === section.key;
        return (
          <AppPressable
            key={`explore-area-${section.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(section.key)}
            scaleTo={0.96}
            style={[styles.areaTab, active && styles.areaTabActive]}
          >
            <View style={[styles.areaIconWrap, active && styles.areaIconWrapActive]}>
              <Image
                accessibilityIgnoresInvertColors
                fadeDuration={0}
                resizeMode="contain"
                source={discoveryIconFor(section.key)}
                style={styles.areaIcon}
              />
            </View>
            <AppText
              color={active ? colors.inverse : colors.textSecondary}
              numberOfLines={1}
              style={styles.areaLabel}
              variant="caption"
            >
              {section.label}
            </AppText>
          </AppPressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  panelWrap: {
    gap: spacing.sm,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 42,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  filterButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterButtonLabel: {
    fontWeight: '700',
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radii.full,
    backgroundColor: colors.inverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontWeight: '800',
    fontSize: 10.5,
    lineHeight: 13,
  },
  clearAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 38,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.full,
    backgroundColor: colors.primarySoft,
  },
  clearAllLabel: {
    fontWeight: '700',
  },
  panel: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.md,
    ...shadows.card,
  },
  panelBody: {
    gap: spacing.md,
  },
  panelFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  footerButton: {
    flex: 1,
    minWidth: 0,
  },
  group: {
    gap: spacing.xs + 2,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  groupLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  groupHint: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  rail: {
    gap: spacing.xs,
    paddingRight: spacing.sm,
    paddingVertical: 1,
  },
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  chipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
  },
  areaRail: {
    gap: spacing.xs + 2,
    paddingRight: spacing.lg,
    paddingVertical: 2,
  },
  areaTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingLeft: 6,
    paddingRight: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  areaTabActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  areaIconWrap: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: '#F2F6F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  areaIconWrapActive: {
    backgroundColor: colors.surface,
  },
  areaIcon: {
    width: 22,
    height: 22,
  },
  areaLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
  },
});
