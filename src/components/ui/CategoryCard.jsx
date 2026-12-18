import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AppIcon from './AppIcon';
import AppPressable from './AppPressable';
import AppText from './AppText';
import { colors, radii, shadows, spacing } from '../../theme/tokens';

const tones = {
  mint: { surface: colors.primarySoft, ink: colors.primary },
  coral: { surface: colors.ctaSoft, ink: colors.cta },
  blue: { surface: colors.infoSoft, ink: colors.info },
  amber: { surface: colors.warningSoft, ink: colors.warning },
  green: { surface: colors.successSoft, ink: colors.success },
  slate: { surface: colors.surfaceMuted, ink: colors.textSecondary },
};

export default function CategoryCard({
  icon,
  label,
  description,
  meta,
  backgroundSource,
  backgroundAspect,
  tone = 'mint',
  active = false,
  onPress,
  style,
}) {
  const palette = tones[tone] || tones.mint;

  return (
    <AppPressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      scaleTo={0.975}
      style={[
        styles.card,
        backgroundSource && styles.cardWithBackground,
        active && styles.cardActive,
        style,
      ]}
    >
      {backgroundSource ? (
        <View pointerEvents="none" style={styles.backgroundFill}>
          <View
            style={
              backgroundAspect
                ? [styles.backgroundFrameAspect, { aspectRatio: backgroundAspect }]
                : styles.backgroundFrame
            }
          >
            <Image
              resizeMode="cover"
              source={backgroundSource}
              style={styles.backgroundImage}
            />
          </View>
          <LinearGradient
            colors={[
              'rgba(2, 22, 15, 0)',
              'rgba(2, 22, 15, 0.45)',
              'rgba(2, 22, 15, 0.86)',
              'rgba(2, 22, 15, 0.94)',
            ]}
            locations={[0, 0.5, 0.78, 1]}
            start={{ x: 0.5, y: 0.2 }}
            end={{ x: 0.5, y: 1 }}
            pointerEvents="none"
            style={styles.scrim}
          />
        </View>
      ) : null}
      <View style={styles.top}>
        <View style={[styles.iconWrap, { backgroundColor: palette.surface }]}>
          <AppIcon name={icon} size={22} color={palette.ink} />
        </View>
        <View style={styles.arrow}>
          <AppIcon name="arrow-top-right" size={15} color={colors.subtle} />
        </View>
      </View>
      <View
        style={[
          styles.copy,
          backgroundSource && styles.copyOnImage,
        ]}
      >
        <AppText
          variant="bodyStrong"
          color={backgroundSource ? colors.inverse : colors.text}
          numberOfLines={1}
          style={backgroundSource && styles.copyShadow}
        >
          {label}
        </AppText>
        {description ? (
          <AppText
            variant="caption"
            color={backgroundSource ? 'rgba(255,255,255,0.9)' : colors.muted}
            numberOfLines={2}
            style={backgroundSource && styles.copyShadow}
          >
            {description}
          </AppText>
        ) : null}
        {meta ? (
          <AppText variant="overline" color={palette.ink} style={styles.meta}>
            {meta}
          </AppText>
        ) : null}
      </View>
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minHeight: 132,
    justifyContent: 'space-between',
    overflow: 'hidden',
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  backgroundFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  backgroundFrame: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  backgroundFrameAspect: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  backgroundImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cardActive: {
    borderColor: colors.primary,
    ...shadows.card,
  },
  cardWithBackground: {
    backgroundColor: colors.surface,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    zIndex: 1,
  },
  iconWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  arrow: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
  },
  copy: {
    gap: 3,
    marginTop: spacing.sm,
    zIndex: 1,
  },
  copyOnImage: {
    alignSelf: 'stretch',
    marginTop: spacing.xs,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  copyShadow: {
    textShadowColor: 'rgba(2, 26, 18, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  meta: {
    marginTop: 2,
  },
});
