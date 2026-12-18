import { useMemo } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, AppPressable, AppText } from '../../components/ui';
import { useLocale } from '../../i18n/LocaleProvider';
import { roleOptions } from '../roles/roles';
import useResponsive from '../../theme/useResponsive';
import { colors, radii, shadows, spacing } from '../../theme/tokens';

const roleTones = {
  customer: { surface: '#EAF2EF', ink: colors.primary },
  professional: { surface: '#E7F6EF', ink: colors.success },
  business: { surface: '#EAF2EF', ink: colors.primaryLight },
  hiring: { surface: '#F1F5F3', ink: colors.primary },
};

const MINT = '#8FE3BE';

function RoleOption({ role, onPress }) {
  const tone = roleTones[role.slug] || roleTones.customer;

  return (
    <AppPressable
      accessibilityRole="button"
      onPress={onPress}
      scaleTo={0.98}
      style={styles.roleCard}
    >
      <View style={[styles.iconTile, { backgroundColor: tone.surface }]}>
        <AppIcon name={role.icon} size={22} color={tone.ink} />
      </View>

      <View style={styles.roleCopy}>
        <AppText color={colors.text} style={styles.roleTitle}>
          {role.title}
        </AppText>
        <AppText
          color={colors.textSecondary}
          numberOfLines={2}
          style={styles.roleDescription}
        >
          {role.description}
        </AppText>
      </View>

      <View style={styles.arrow}>
        <AppIcon name="arrow-right" size={17} color={colors.primary} />
      </View>
    </AppPressable>
  );
}

export default function HomeScreen() {
  const { t } = useLocale();
  const responsive = useResponsive();
  const insets = useSafeAreaInsets();

  const roles = useMemo(
    () =>
      roleOptions.map((role) => ({
        ...role,
        title: t(`roles.${role.slug}.title`),
        description: t(`roles.${role.slug}.description`),
      })),
    [t]
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="light" />

      <View pointerEvents="none" style={styles.headerBackdrop}>
        <View style={styles.headerOrbLarge} />
        <View style={styles.headerOrbSmall} />
      </View>

      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Image
              accessibilityLabel="KonnectX logo"
              resizeMode="contain"
              source={require('../../../assets/logo.png')}
              style={styles.brandLogo}
            />
          </View>
          <View style={styles.brandText}>
            <AppText color={colors.inverse} style={styles.brandName}>
              KonnectX
            </AppText>
            <AppText color={MINT} style={styles.brandCaption}>
              {t('home.accountTypeCaption')}
            </AppText>
          </View>
        </View>

        <AppText color={colors.inverse} style={styles.title}>
          {t('home.sectionTitle')}
        </AppText>
        <AppText color="#CFE0D9" style={styles.subtitle}>
          {t('home.sectionSubtitle')}
        </AppText>
      </View>

      <View style={styles.sheet}>
        <LinearGradient
          colors={['#F1F8F4', '#FFFFFF', '#E7F1EC']}
          locations={[0, 0.4, 1]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <ScrollView
          alwaysBounceVertical={false}
          bounces={false}
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: responsive.horizontalPadding,
              paddingBottom: insets.bottom + spacing.xl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.roleList}>
            {roles.map((role) => (
              <RoleOption
                key={role.slug}
                onPress={() => router.push(`/${role.slug}`)}
                role={role}
              />
            ))}
          </View>

          <View style={styles.tip}>
            <View style={styles.tipIcon}>
              <AppIcon name="swap-horizontal" size={15} color={colors.success} />
            </View>
            <AppText variant="caption" color={colors.textSecondary} style={styles.tipText}>
              {t('home.heroFootnote')}
            </AppText>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.primary,
  },
  headerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    height: 280,
    overflow: 'hidden',
  },
  header: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl + spacing.xs,
  },
  headerOrbLarge: {
    position: 'absolute',
    top: -110,
    right: -70,
    width: 230,
    height: 230,
    borderRadius: 115,
    backgroundColor: '#15503E',
  },
  headerOrbSmall: {
    position: 'absolute',
    top: 76,
    right: 44,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: 'rgba(143,227,190,0.35)',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  brandMark: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  brandLogo: {
    width: 28,
    height: 28,
  },
  brandText: {
    gap: 1,
  },
  brandName: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  brandCaption: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  title: {
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '800',
    letterSpacing: -0.7,
    maxWidth: 330,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  sheet: {
    flex: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: '#F1F8F4',
  },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    paddingTop: spacing.xl,
    gap: spacing.lg,
  },
  roleList: {
    gap: spacing.sm + 2,
  },
  roleCard: {
    minHeight: 96,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  iconTile: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  roleCopy: {
    flex: 1,
    gap: 3,
  },
  roleTitle: {
    fontSize: 16.5,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  roleDescription: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
  },
  arrow: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.lg,
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.08)',
  },
  tipIcon: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.successSoft,
  },
  tipText: {
    flex: 1,
    fontWeight: '600',
  },
});
