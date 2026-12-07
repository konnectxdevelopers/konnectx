import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  Animated,
  FlatList,
  Image,
  PanResponder,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon, AppText } from '../../components/ui';
import { nextRouteForUser, useAuth } from '../../auth/AuthProvider';
import { useLocale } from '../../i18n/LocaleProvider';
import useResponsive from '../../theme/useResponsive';
import { colors, motion, radii, shadows, spacing } from '../../theme/tokens';

const slides = [
  { id: 'business', illustration: BusinessIllustration },
  { id: 'professionals', illustration: PeopleIllustration },
  { id: 'work', illustration: WorkIllustration },
];
const connectionFeatureIcons = [
  'account-multiple-outline',
  'handshake-outline',
  'briefcase-outline',
  'puzzle-outline',
];
const businessFeatureIcons = [
  'map-marker-outline',
  'briefcase-outline',
  'shield-check-outline',
  'chart-line',
];
const businessFeatureColors = [colors.cta, colors.primary, colors.cta, colors.success];
const projectFeatureIcons = ['chart-bar', 'inbox-outline', 'wallet-outline', 'clock-outline'];

export default function OnboardingScreen() {
  const { width, height } = useWindowDimensions();
  const responsive = useResponsive();
  const { t } = useLocale();
  const { session } = useAuth();
  const listRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const pageWidth = width - responsive.horizontalPadding * 2;
  const artHeight = Math.min(Math.max(height * 0.27, 168), 232);
  const promoArtHeight = Math.min(pageWidth * (350 / 598), Math.max(height * 0.31, 180), 380);
  const dashboardArtHeight = Math.min(Math.max(height * 0.3, 210), 380);
  const projectArtHeight = Math.min(pageWidth * (148 / 260), Math.max(height * 0.28, 180), 380);
  const usesPromoHeader = activeIndex < slides.length;

  const continueOnboarding = () => {
    if (activeIndex === 0) {
      router.replace(session?.user ? nextRouteForUser(session.user) : '/welcome');
      return;
    }

    if (activeIndex === slides.length - 1) {
      router.replace('/welcome');
      return;
    }

    const nextIndex = activeIndex + 1;
    setActiveIndex(nextIndex);
    listRef.current?.scrollToOffset({ offset: pageWidth * nextIndex, animated: true });
  };

  const updateIndex = (event) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
    setActiveIndex(Math.min(Math.max(nextIndex, 0), slides.length - 1));
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, usesPromoHeader && styles.promoSafeArea]}
      edges={['top', 'bottom']}
    >
      {usesPromoHeader ? <PromoBackdrop height={height} width={width} /> : null}
      <PromoWaves height={height} includePalms={activeIndex === 2} />
      <StatusBar style={usesPromoHeader ? 'light' : 'dark'} />
      <View
        style={[
          styles.shell,
          usesPromoHeader && styles.promoShell,
          { paddingHorizontal: responsive.horizontalPadding },
        ]}
      >
        <View style={styles.header}>
          <View style={[styles.brandLockup, usesPromoHeader && styles.promoBrandLockup]}>
            <View style={styles.brandMark}>
              <Image
                accessibilityLabel="KonnectX logo"
                resizeMode="contain"
                source={require('../../../assets/logo.png')}
                style={[styles.brandLogo, usesPromoHeader && styles.promoBrandLogo]}
              />
            </View>
            <AppText
              variant="subtitle"
              color={usesPromoHeader ? colors.inverse : colors.primary}
              style={styles.brand}
            >
              KonnectX
            </AppText>
          </View>
          <View style={[styles.stepPill, usesPromoHeader && styles.promoStepPill]}>
            <AppText
              variant="caption"
              color={usesPromoHeader ? colors.inverse : colors.primary}
              style={styles.stepText}
            >
              {`0${activeIndex + 1} / 0${slides.length}`}
            </AppText>
          </View>
        </View>

        <View style={styles.progressTrack}>
          {slides.map((slide, index) => (
            <View
              key={slide.id}
              style={[
                styles.progressSegment,
                usesPromoHeader && styles.promoProgressSegment,
                index <= activeIndex &&
                  (usesPromoHeader ? styles.promoProgressSegmentActive : styles.progressSegmentActive),
              ]}
            />
          ))}
        </View>

        <FlatList
          ref={listRef}
          alwaysBounceVertical={false}
          bounces={false}
          data={slides}
          horizontal
          keyExtractor={(slide) => slide.id}
          onMomentumScrollEnd={updateIndex}
          pagingEnabled
          renderItem={({ item }) => (
            <OnboardingPage
              artHeight={
                item.id === 'business'
                  ? promoArtHeight
                  : item.id === 'work'
                    ? projectArtHeight
                    : item.id === 'professionals'
                    ? dashboardArtHeight
                    : artHeight
              }
              slide={item}
              t={t}
              width={pageWidth}
            />
          )}
          showsHorizontalScrollIndicator={false}
          style={styles.pager}
        />

        <View style={styles.footer}>
          <View style={styles.dots}>
            {slides.map((slide, index) => (
              <View
                key={slide.id}
                style={[styles.dot, index === activeIndex && styles.dotActive]}
              />
            ))}
          </View>
          <ContinueDragButton
            instruction={t('onboarding.illustrations.dragToContinue')}
            onComplete={continueOnboarding}
            title={t('common.continue')}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

function PromoBackdrop({ height, width }) {
  const dotCount = Math.ceil(width / 42) * 5;

  return (
    <View pointerEvents="none" style={styles.promoBackdrop}>
      <LinearGradient
        colors={['#073126', '#14523F', '#E4F0E9']}
        locations={[0, 0.46, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{ height: Math.max(height * 0.54, 390) }}
      />
      <View style={styles.promoDotPattern}>
        {Array.from({ length: dotCount }, (_, index) => (
          <View
            key={index}
            style={[
              styles.promoDot,
              {
                left: (index % Math.ceil(width / 42)) * 42 + 12,
                top: Math.floor(index / Math.ceil(width / 42)) * 34 + 8,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

function PromoWaves({ height, includePalms }) {
  return (
    <View
      pointerEvents="none"
      style={[styles.promoWaves, { height: Math.max(height * 0.24, 155) }]}
    >
      <View style={styles.promoWavePeach} />
      <View style={styles.promoWaveBack} />
      <View style={styles.promoWaveFront} />
      {includePalms ? (
        <>
          <PalmTree side="left" />
          <PalmTree side="right" />
          <View style={[styles.wavePebble, styles.wavePebbleLeft]} />
          <View style={[styles.wavePebble, styles.wavePebbleRight]} />
          <View style={[styles.wavePebble, styles.wavePebbleAccent]} />
        </>
      ) : null}
    </View>
  );
}

function PalmTree({ side }) {
  const isRight = side === 'right';

  return (
    <View style={[styles.palmTree, isRight ? styles.palmTreeRight : styles.palmTreeLeft]}>
      <View style={styles.palmTrunk} />
      <View style={[styles.palmLeaf, styles.palmLeafOne]} />
      <View style={[styles.palmLeaf, styles.palmLeafTwo]} />
      <View style={[styles.palmLeaf, styles.palmLeafThree]} />
      <View style={[styles.palmLeaf, styles.palmLeafFour]} />
      <View style={[styles.palmLeaf, styles.palmLeafFive]} />
    </View>
  );
}

function ContinueDragButton({ instruction, onComplete, title }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const [translateX] = useState(() => new Animated.Value(0));
  const maxTranslation = Math.max(trackWidth - 72, 0);

  const resetHandle = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: false,
      ...motion.spring,
    }).start();
  };

  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderMove: (_, gesture) => {
      translateX.setValue(Math.min(Math.max(gesture.dx, 0), maxTranslation));
    },
    onPanResponderRelease: (_, gesture) => {
      if (maxTranslation > 0 && gesture.dx >= maxTranslation * 0.78) {
        Animated.timing(translateX, {
          toValue: maxTranslation,
          duration: 100,
          useNativeDriver: false,
        }).start(onComplete);
        return;
      }
      resetHandle();
    },
    onPanResponderTerminate: resetHandle,
  });

  return (
    <View
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        setTrackWidth(width);
      }}
      style={styles.dragTrack}
    >
      <View style={styles.dragButtonLabel} pointerEvents="none">
        <AppText variant="subtitle" color={colors.inverse} style={styles.dragButtonTitle}>
          {title}
        </AppText>
        <AppText variant="caption" color="#C4D7CE">
          {instruction}
        </AppText>
      </View>
      <View style={styles.dragDestination}>
        <AppIcon name="check" size={25} color={colors.inverse} />
      </View>
      <Animated.View
        {...responder.panHandlers}
        accessibilityHint={instruction}
        accessibilityLabel={title}
        accessibilityRole="button"
        onAccessibilityTap={onComplete}
        style={[
          styles.dragHandle,
          { transform: [{ translateX }] },
          trackWidth === 0 && styles.dragHandleHidden,
        ]}
      >
        <AppIcon name="arrow-right" size={26} color={colors.primary} />
      </Animated.View>
    </View>
  );
}

function OnboardingPage({ width, artHeight, slide, t }) {
  const Illustration = slide.illustration;
  const copy = t(`onboarding.slides.${slide.id}`);
  const isBusiness = slide.id === 'business';
  const isProfessional = slide.id === 'professionals';
  const isWork = slide.id === 'work';
  const usesFeaturedLayout = isBusiness || isProfessional || isWork;
  const featureIcons = isProfessional ? connectionFeatureIcons : projectFeatureIcons;

  return (
    <View style={[styles.page, { width }]}>
      <ScrollView
        bounces={false}
        contentContainerStyle={usesFeaturedLayout ? styles.promoPageContent : styles.pageContent}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        style={styles.pageScroll}
      >
        {isBusiness ? (
          <View style={styles.promoContent}>
            <Illustration height={artHeight} t={t} />

            <View style={styles.promoBadge}>
              <AppText variant="caption" color={colors.primary} style={styles.promoBadgeText}>
                {copy.eyebrow}
              </AppText>
            </View>

            <AppText variant="h1" style={styles.promoTitle} align="center">
              {copy.title}
            </AppText>
            <AppText
              variant="body"
              size={16}
              color={colors.textSecondary}
              style={styles.promoSubtitle}
              align="center"
            >
              {copy.subtitle}
            </AppText>

            <View style={styles.promoFeatures}>
              {copy.points.slice(0, 4).map((point, index) => (
                <View key={point} style={styles.promoFeatureCard}>
                  <View style={styles.promoFeatureTop}>
                    <View style={styles.promoFeatureCheck}>
                      <AppIcon name="check" size={17} color={colors.inverse} />
                    </View>
                    <View style={styles.promoFeatureIcon}>
                      <AppIcon
                        name={businessFeatureIcons[index]}
                        size={18}
                        color={businessFeatureColors[index]}
                      />
                    </View>
                  </View>
                  <AppText
                    variant="caption"
                    color={colors.primary}
                    style={styles.promoFeatureText}
                  >
                    {point}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        ) : isProfessional || isWork ? (
          <View style={styles.promoContent}>
            <Illustration height={artHeight} t={t} />

            <View style={styles.promoBadge}>
              <AppText variant="caption" color={colors.primary} style={styles.promoBadgeText}>
                {copy.eyebrow}
              </AppText>
            </View>

            <AppText variant="h1" style={styles.promoTitle} align="center">
              {copy.title}
            </AppText>
            <AppText
              variant="body"
              size={16}
              color={colors.textSecondary}
              style={styles.promoSubtitle}
              align="center"
            >
              {copy.subtitle}
            </AppText>

            <View style={styles.connectionFeatures}>
              {copy.points.slice(0, 4).map((point, index) => (
                <View key={point} style={styles.connectionFeatureCard}>
                  <View style={styles.connectionFeatureIcons}>
                    <View style={styles.promoFeatureCheck}>
                      <AppIcon name="check" size={17} color={colors.inverse} />
                    </View>
                    <View style={styles.connectionFeatureIcon}>
                      <AppIcon
                        name={featureIcons[index]}
                        size={20}
                        color={index === 1 || index === 3 ? colors.cta : colors.primary}
                      />
                    </View>
                  </View>
                  <AppText
                    variant="caption"
                    color={colors.primary}
                    style={styles.promoFeatureText}
                  >
                    {point}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        ) : (
          <>
            <Illustration height={artHeight} t={t} />
            <View style={styles.copy}>
              <AppText variant="overline" color={colors.cta}>
                {copy.eyebrow}
              </AppText>
              <AppText variant="h2" style={styles.title}>
                {copy.title}
              </AppText>
              <AppText variant="body" color={colors.muted} style={styles.subtitle}>
                {copy.subtitle}
              </AppText>

              <View style={styles.pointGrid}>
                {copy.points.map((point) => (
                  <View key={point} style={styles.point}>
                    <View style={styles.pointCheck}>
                      <AppIcon name="check" size={11} color={colors.primary} />
                    </View>
                    <AppText variant="caption" color={colors.textSecondary} style={styles.pointText}>
                      {point}
                    </AppText>
                  </View>
                ))}
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function BusinessIllustration({ height }) {
  return (
    <View style={[styles.promoStage, { height }]}>
      <Image
        accessibilityLabel="Profile visits increased by 28 percent this month"
        resizeMode="contain"
        source={require('../../../assets/onboarding-profile-visits.jpeg')}
        style={styles.promoImage}
      />
    </View>
  );
}

function PeopleIllustration({ height, t }) {
  const copy = t('onboarding.illustrations');

  return (
    <View style={[styles.connectionStage, { height }]}>
      <View style={styles.connectionCard}>
        <View style={styles.connectionHeader}>
          <View style={styles.connectionHeaderIcon}>
            <AppIcon name="account-multiple-outline" size={25} color={colors.primary} />
          </View>
          <View style={styles.connectionHeaderLines}>
            <View style={styles.connectionHeaderLine} />
            <View style={styles.connectionHeaderLineShort} />
          </View>
          <View style={styles.connectionStatus}>
            <View style={styles.connectionStatusDot} />
            <AppText variant="caption" color={colors.primary} style={styles.connectionStatusText}>
              {copy.growing}
            </AppText>
          </View>
        </View>

        <View style={styles.connectionBody}>
          <View style={styles.connectionMetric}>
            <AppText variant="overline" color={colors.muted} style={styles.connectionMetricLabel}>
              {copy.newConnections}
            </AppText>
            <AppText style={styles.connectionMetricValue}>+12</AppText>
            <View style={styles.connectionTrend}>
              <AppIcon name="trending-up" size={20} color={colors.success} />
              <AppText variant="label" color={colors.success} style={styles.connectionTrendText}>
                {copy.thisWeek}
              </AppText>
            </View>
            <AppText variant="caption" color={colors.muted} style={styles.connectionCaption}>
              {copy.networkGrowingCaption}
            </AppText>
          </View>

          <View style={styles.connectionDiagram}>
            <View style={styles.connectionRing} />
            <View style={styles.connectionLineHorizontal} />
            <View style={styles.connectionLineVertical} />
            <View style={[styles.connectionNode, styles.connectionNodeTop]}>
              <AppIcon name="tools" size={22} color={colors.primary} />
            </View>
            <View style={[styles.connectionNode, styles.connectionNodeLeft]}>
              <AppIcon name="palette-outline" size={22} color={colors.cta} />
            </View>
            <View style={[styles.connectionNode, styles.connectionNodeRight]}>
              <AppIcon name="account-multiple-outline" size={22} color={colors.primary} />
            </View>
            <View style={[styles.connectionNode, styles.connectionNodeBottom]}>
              <AppIcon name="home-outline" size={22} color={colors.success} />
            </View>
            <View style={styles.connectionCenter}>
              <AppIcon name="account-group" size={30} color={colors.inverse} />
            </View>
          </View>
        </View>
          </View>
        </View>
  );
}

function WorkIllustration({ height, t }) {
  const copy = t('onboarding.illustrations');
  const tasks = [
    { title: copy.confirmScope, complete: true },
    { title: copy.reviewProposal, complete: true },
    { title: copy.approveTimeline, complete: false },
  ];

  return (
    <View style={[styles.projectStage, { height }]}>
      <View style={styles.projectCard}>
        <View style={styles.projectHeader}>
          <View style={styles.projectHeaderIcon}>
            <AppIcon name="layers-outline" size={25} color={colors.primary} />
          </View>
          <View style={styles.projectHeaderLines}>
            <View style={styles.projectHeaderLine} />
            <View style={styles.projectHeaderLineShort} />
          </View>
          <View style={styles.projectStatus}>
            <View style={styles.projectStatusDot} />
            <AppText variant="caption" color={colors.primary} style={styles.projectStatusText}>
              {copy.onTrack}
            </AppText>
          </View>
        </View>

        <AppText variant="overline" color={colors.muted} style={styles.projectProgressLabel}>
          {copy.projectProgress}
        </AppText>
        <View style={styles.projectBody}>
          <View style={styles.projectSummary}>
            <View style={styles.projectRing}>
              <View style={styles.projectRingCenter}>
                <AppText style={styles.projectPercent}>68%</AppText>
              </View>
            </View>
            <AppText
              variant="label"
              color={colors.primary}
              numberOfLines={1}
              style={styles.projectName}
            >
              {copy.projectName}
            </AppText>
          </View>

          <View style={styles.projectTasks}>
            {tasks.map((task) => (
              <View key={task.title} style={styles.projectTask}>
                <View
                  style={[
                    styles.projectTaskCheck,
                    task.complete ? styles.projectTaskCheckDone : styles.projectTaskCheckPending,
                  ]}
                >
                  {task.complete ? (
                    <AppIcon name="check" size={16} color={colors.inverse} />
                  ) : null}
                </View>
                <AppText
                  variant="caption"
                  color={colors.primary}
                  numberOfLines={1}
                  style={styles.projectTaskText}
                >
                  {task.title}
                </AppText>
              </View>
            ))}
          </View>
        </View>
    </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  promoSafeArea: {
    backgroundColor: '#F3F8F5',
  },
  promoBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    bottom: 0,
  },
  promoDotPattern: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    height: 245,
  },
  promoDot: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  promoWaves: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  promoWavePeach: {
    position: 'absolute',
    right: '-20%',
    bottom: -96,
    left: '-20%',
    height: 170,
    borderRadius: radii.pill,
    backgroundColor: '#F4D9CB',
  },
  promoWaveBack: {
    position: 'absolute',
    left: '-22%',
    bottom: 26,
    width: '145%',
    height: 100,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(226,237,230,0.9)',
    transform: [{ rotate: '-4deg' }],
  },
  promoWaveFront: {
    position: 'absolute',
    right: '-26%',
    bottom: -62,
    width: '150%',
    height: 138,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(196,216,204,0.9)',
    transform: [{ rotate: '4deg' }],
  },
  palmTree: {
    position: 'absolute',
    bottom: 4,
    width: 52,
    height: 80,
  },
  palmTreeLeft: {
    left: 8,
  },
  palmTreeRight: {
    right: 8,
    transform: [{ scaleX: -1 }],
  },
  palmTrunk: {
    position: 'absolute',
    bottom: 0,
    left: 24,
    width: 3,
    height: 62,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    transform: [{ rotate: '-5deg' }],
  },
  palmLeaf: {
    position: 'absolute',
    top: 8,
    left: 24,
    width: 30,
    height: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  palmLeafOne: {
    transform: [{ rotate: '-55deg' }],
  },
  palmLeafTwo: {
    top: 2,
    left: 18,
    transform: [{ rotate: '-30deg' }],
  },
  palmLeafThree: {
    top: 0,
    left: 12,
    transform: [{ rotate: '-5deg' }],
  },
  palmLeafFour: {
    top: 3,
    left: 7,
    transform: [{ rotate: '25deg' }],
  },
  palmLeafFive: {
    top: 10,
    left: 3,
    transform: [{ rotate: '52deg' }],
  },
  wavePebble: {
    position: 'absolute',
    bottom: 18,
    width: 8,
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  wavePebbleLeft: {
    left: '37%',
  },
  wavePebbleRight: {
    left: '66%',
  },
  wavePebbleAccent: {
    right: '16%',
    width: 7,
    backgroundColor: '#E8A68A',
  },
  shell: {
    flex: 1,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
  },
  promoShell: {
    paddingBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginBottom: spacing.md,
  },
  promoBrandLockup: {
    gap: spacing.md,
  },
  brandLockup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brandMark: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  brandLogo: {
    width: 32,
    height: 32,
  },
  promoBrandLogo: {
    width: 35,
    height: 35,
  },
  brand: {
    fontSize: 23,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  stepPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  promoStepPill: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  stepText: {
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  progressTrack: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.border,
  },
  progressSegmentActive: {
    backgroundColor: colors.primary,
  },
  promoProgressSegment: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  promoProgressSegmentActive: {
    backgroundColor: colors.cta,
  },
  pager: {
    flex: 1,
  },
  page: {
    flex: 1,
  },
  pageScroll: {
    flex: 1,
  },
  pageContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  promoPageContent: {
    flexGrow: 1,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  promoContent: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'space-between',
  },
  promoBadge: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: '#F5E9DE',
  },
  promoBadgeText: {
    fontWeight: '700',
    letterSpacing: 1.8,
    color: colors.cta,
  },
  promoTitle: {
    fontSize: 29,
    lineHeight: 35,
    letterSpacing: -0.8,
    fontWeight: '800',
  },
  promoSubtitle: {
    lineHeight: 24,
    paddingHorizontal: spacing.sm,
  },
  promoStage: {
    overflow: 'hidden',
    marginTop: spacing.md,
    borderRadius: radii.xl,
  },
  promoImage: {
    width: '100%',
    height: '100%',
  },
  connectionStage: {
    overflow: 'hidden',
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: 38,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.36)',
    backgroundColor: 'rgba(210,231,218,0.78)',
    ...shadows.raised,
  },
  connectionCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  connectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  connectionHeaderIcon: {
    width: 43,
    height: 43,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.lg,
    backgroundColor: '#E4F0E9',
  },
  connectionHeaderLines: {
    flex: 1,
    gap: spacing.xs,
  },
  connectionHeaderLine: {
    width: '100%',
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  connectionHeaderLineShort: {
    width: '68%',
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: '#DFEBE4',
  },
  connectionStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: '#EAF4ED',
  },
  connectionStatusDot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: '#19A35C',
  },
  connectionStatusText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  connectionBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  connectionMetric: {
    flex: 1,
    gap: spacing.xs,
  },
  connectionMetricLabel: {
    fontSize: 10,
    letterSpacing: 1.4,
    fontWeight: '800',
  },
  connectionMetricValue: {
    color: colors.primary,
    fontSize: 52,
    lineHeight: 56,
    fontWeight: '800',
    letterSpacing: -1.8,
  },
  connectionTrend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  connectionTrendText: {
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  connectionCaption: {
    marginTop: spacing.xs,
    fontSize: 12,
    lineHeight: 17,
  },
  connectionDiagram: {
    position: 'relative',
    width: '48%',
    maxWidth: 170,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectionRing: {
    position: 'absolute',
    top: '6%',
    right: '6%',
    bottom: '6%',
    left: '6%',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#A9C0B5',
    borderRadius: radii.pill,
  },
  connectionLineHorizontal: {
    position: 'absolute',
    top: '50%',
    right: 0,
    left: 0,
    height: 1,
    backgroundColor: '#8AA399',
  },
  connectionLineVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 1,
    backgroundColor: '#8AA399',
  },
  connectionNode: {
    position: 'absolute',
    zIndex: 1,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  connectionNodeTop: {
    top: 0,
    left: '50%',
    transform: [{ translateX: -22 }],
  },
  connectionNodeLeft: {
    top: '50%',
    left: 0,
    transform: [{ translateY: -22 }],
  },
  connectionNodeRight: {
    top: '50%',
    right: 0,
    transform: [{ translateY: -22 }],
  },
  connectionNodeBottom: {
    bottom: 0,
    left: '50%',
    transform: [{ translateX: -22 }],
  },
  connectionCenter: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    zIndex: 2,
    width: 82,
    height: 82,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 7,
    borderColor: colors.surface,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    transform: [{ translateX: -41 }, { translateY: -41 }],
    ...shadows.card,
  },
  promoFeatures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  promoFeatureCard: {
    width: '48%',
    minHeight: 92,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: '#E0ECE4',
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  promoFeatureTop: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  promoFeatureCheck: {
    width: 31,
    height: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  promoFeatureIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: '#E4F0E9',
  },
  promoFeatureText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
  },
  connectionFeatures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  connectionFeatureCard: {
    width: '48%',
    minHeight: 106,
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E0ECE4',
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  connectionFeatureIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  connectionFeatureIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: '#E4F0E9',
  },
  dragTrack: {
    position: 'relative',
    width: '100%',
    minHeight: 72,
    overflow: 'hidden',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    ...shadows.brand,
  },
  dragHandle: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    zIndex: 2,
  },
  dragHandleHidden: {
    opacity: 0,
  },
  dragButtonLabel: {
    position: 'absolute',
    top: 0,
    right: 68,
    bottom: 0,
    left: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dragButtonTitle: {
    fontWeight: '800',
  },
  dragDestination: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.cta,
    zIndex: 1,
  },
  projectStage: {
    overflow: 'hidden',
    marginTop: spacing.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.36)',
    borderRadius: 38,
    backgroundColor: 'rgba(210,231,218,0.78)',
    ...shadows.raised,
  },
  projectCard: {
    flex: 1,
    padding: spacing.sm + 2,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  projectHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  projectHeaderIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.lg,
    backgroundColor: '#E4F0E9',
  },
  projectHeaderLines: {
    flex: 1,
    gap: spacing.xs,
  },
  projectHeaderLine: {
    width: '100%',
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  projectHeaderLineShort: {
    width: '68%',
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: '#DFEBE4',
  },
  projectStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.sm - 1,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: '#EAF4ED',
  },
  projectStatusDot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: '#19A35C',
  },
  projectStatusText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  projectProgressLabel: {
    marginTop: spacing.sm,
    fontSize: 9,
    letterSpacing: 1.3,
    fontWeight: '800',
  },
  projectBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  projectSummary: {
    width: '40%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  projectRing: {
    width: '72%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 7,
    borderTopColor: colors.cta,
    borderRightColor: colors.cta,
    borderBottomColor: colors.cta,
    borderLeftColor: '#DDE9E3',
    borderRadius: radii.pill,
    transform: [{ rotate: '-22deg' }],
  },
  projectRingCenter: {
    width: '82%',
    height: '82%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    transform: [{ rotate: '22deg' }],
  },
  projectPercent: {
    color: colors.primary,
    fontSize: 26,
    lineHeight: 31,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  projectName: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  projectTasks: {
    flex: 1,
    gap: spacing.xs,
  },
  projectTask: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  projectTaskCheck: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: 6,
  },
  projectTaskCheckDone: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  projectTaskCheckPending: {
    borderColor: colors.cta,
  },
  projectTaskText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
  },
  stage: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.xxl,
    borderWidth: 1,
  },
  stageWarm: {
    borderColor: '#F6DFD0',
    backgroundColor: '#FFF3EB',
  },
  copy: {
    marginTop: spacing.lg,
  },
  title: {
    marginTop: spacing.xs,
    letterSpacing: -0.7,
  },
  subtitle: {
    marginTop: spacing.sm,
  },
  pointGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  point: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pointCheck: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.primaryMuted,
  },
  pointText: {
    flex: 1,
    fontWeight: '500',
    lineHeight: 16,
  },
  footer: {
    paddingTop: spacing.md,
  },
  dots: {
    height: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.borderStrong,
  },
  dotActive: {
    width: 26,
    backgroundColor: colors.primary,
  },
});
