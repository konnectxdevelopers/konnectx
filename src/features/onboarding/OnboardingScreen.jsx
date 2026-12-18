import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  Animated,
  FlatList,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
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
  {
    id: 'business',
    accent: 'customers',
    icons: ['map-marker-outline', 'briefcase-outline', 'shield-check-outline', 'chart-line'],
  },
  {
    id: 'professionals',
    accent: 'people',
    icons: ['account-tie-outline', 'handshake-outline', 'compass-outline', 'account-group-outline'],
  },
  {
    id: 'welcome',
    accent: 'grow',
  },
];

const WELCOME_INDEX = slides.length - 1;

const welcomeBenefits = [
  { icon: 'account-switch-outline' },
  { icon: 'briefcase-outline' },
  { icon: 'shield-check-outline' },
];

const featureTints = [
  { bg: '#E4F0E9', icon: colors.primary },
  { bg: '#E7F6EF', icon: colors.success },
  { bg: '#E4F0E9', icon: colors.primary },
  { bg: '#E7F6EF', icon: colors.success },
];

const MAX_CONTENT_WIDTH = 520;
const MINT = '#8FE3BE';
const MINT_SOFT = '#D6F2E4';

export default function OnboardingScreen() {
  const { height } = useWindowDimensions();
  const responsive = useResponsive();
  const { t } = useLocale();
  const { session } = useAuth();
  const params = useLocalSearchParams();
  const listRef = useRef(null);

  const requestedSlide = Number(Array.isArray(params.slide) ? params.slide[0] : params.slide);
  const initialIndex =
    Number.isFinite(requestedSlide) && requestedSlide > 1
      ? Math.min(Math.max(Math.round(requestedSlide) - 1, 0), WELCOME_INDEX)
      : 0;
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const didInitialScroll = useRef(false);

  const compact = height < 760 || responsive.isSmall;
  const pageWidth = Math.min(
    responsive.width - responsive.horizontalPadding * 2,
    MAX_CONTENT_WIDTH,
  );
  const heroHeight = compact ? 200 : responsive.isTablet ? 248 : 216;
  const welcomeHeroHeight = compact ? 102 : responsive.isTablet ? 204 : 178;
  const onWelcome = activeIndex === WELCOME_INDEX;

  const snapToInitialSlide = () => {
    if (didInitialScroll.current || initialIndex === 0) return;
    didInitialScroll.current = true;
    listRef.current?.scrollToOffset({ offset: pageWidth * initialIndex, animated: false });
  };

  useEffect(() => {
    if (initialIndex === 0) return undefined;
    const frame = requestAnimationFrame(snapToInitialSlide);
    return () => cancelAnimationFrame(frame);
  });

  const finishToWelcome = () => {
    if (activeIndex === WELCOME_INDEX) return;
    setActiveIndex(WELCOME_INDEX);
    listRef.current?.scrollToOffset({ offset: pageWidth * WELCOME_INDEX, animated: true });
  };

  const start = () => {
    if (session) {
      router.replace(nextRouteForUser(session.user));
      return;
    }
    router.push('/signup');
  };

  const login = () => {
    router.push('/login');
  };

  const updateIndex = (event) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
    setActiveIndex(Math.min(Math.max(nextIndex, 0), WELCOME_INDEX));
  };

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={['#F4F9F6', '#FFFFFF', '#E7F1EC']}
        locations={[0, 0.5, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={[styles.orb, styles.orbTop]} />
      <View pointerEvents="none" style={[styles.orb, styles.orbBottom]} />

      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={[styles.shell, { width: pageWidth }]}>
          <View style={styles.header}>
            <View style={styles.brandLockup}>
              <View style={styles.brandMark}>
                <Image
                  accessibilityLabel="KonnectX logo"
                  resizeMode="contain"
                  source={require('../../../assets/logo.png')}
                  style={styles.brandLogo}
                />
              </View>
              <AppText variant="subtitle" color={colors.primary} style={styles.brandName}>
                KonnectX
              </AppText>
            </View>
            <View style={styles.stepPill}>
              <AppText variant="caption" color={colors.primary} style={styles.stepText}>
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
                  index <= activeIndex && styles.progressSegmentActive,
                ]}
              />
            ))}
          </View>

          <FlatList
            ref={listRef}
            alwaysBounceVertical={false}
            bounces={false}
            contentOffset={{ x: initialIndex * pageWidth, y: 0 }}
            data={slides}
            getItemLayout={(_, index) => ({
              length: pageWidth,
              offset: pageWidth * index,
              index,
            })}
            horizontal
            initialNumToRender={3}
            initialScrollIndex={initialIndex}
            keyExtractor={(slide) => slide.id}
            onLayout={snapToInitialSlide}
            onMomentumScrollEnd={updateIndex}
            onScroll={updateIndex}
            pagingEnabled
            renderItem={({ item }) => (
              <OnboardingPage
                compact={compact}
                heroHeight={item.id === 'welcome' ? welcomeHeroHeight : heroHeight}
                id={item.id}
                login={login}
                pageWidth={pageWidth}
                session={session}
                slide={item}
                start={start}
                t={t}
              />
            )}
            scrollEventThrottle={16}
            showsHorizontalScrollIndicator={false}
            style={styles.pager}
          />

          {onWelcome ? null : (
            <View style={styles.footer}>
              <SkipDragButton
                instruction={t('onboarding.illustrations.dragToSkip')}
                onComplete={finishToWelcome}
                title={t('onboarding.illustrations.skip')}
              />
            </View>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

function SkipDragButton({ instruction, onComplete, title }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const [translateX] = useState(() => new Animated.Value(0));
  const handleSize = 52;
  const maxTranslation = Math.max(trackWidth - handleSize - 12, 0);

  const resetHandle = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: false,
      ...motion.spring,
    }).start();
  };

  const complete = () => {
    if (maxTranslation > 0) {
      Animated.timing(translateX, {
        toValue: maxTranslation,
        duration: 140,
        useNativeDriver: false,
      }).start(() => onComplete());
      return;
    }
    onComplete();
  };

  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderMove: (_, gesture) => {
      translateX.setValue(Math.min(Math.max(gesture.dx, 0), maxTranslation));
    },
    onPanResponderRelease: (_, gesture) => {
      if (maxTranslation > 0 && gesture.dx >= maxTranslation * 0.7) {
        complete();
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
      <LinearGradient
        colors={['#14523F', '#0B3B2E']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <View pointerEvents="none" style={styles.dragButtonLabel}>
        <AppText color={colors.inverse} style={styles.dragButtonTitle}>
          {title}
        </AppText>
        <AppText color="#BFD6CC" style={styles.dragButtonHint}>
          {instruction}
        </AppText>
      </View>

      <Pressable
        accessibilityLabel={title}
        accessibilityRole="button"
        hitSlop={6}
        onPress={complete}
        style={({ pressed }) => [
          styles.dragDestination,
          pressed && styles.dragDestinationPressed,
        ]}
      >
        <View style={styles.dragChevrons}>
          {[0, 1, 2].map((item) => (
            <View
              key={item}
              style={[item > 0 && styles.dragChevronOverlap, { opacity: 0.45 + item * 0.275 }]}
            >
              <AppIcon name="chevron-right" size={22} color={colors.inverse} />
            </View>
          ))}
        </View>
      </Pressable>

      <Animated.View
        {...responder.panHandlers}
        accessibilityHint={instruction}
        accessibilityLabel={title}
        accessibilityRole="button"
        onAccessibilityTap={complete}
        style={[styles.dragHandle, { transform: [{ translateX }] }]}
      >
        <AppIcon name="arrow-right" size={24} color={colors.primary} />
      </Animated.View>
    </View>
  );
}

function OnboardingPage({ compact, heroHeight, id, login, pageWidth, session, slide, start, t }) {
  const copy = t(`onboarding.slides.${slide.id}`);
  const art = t('onboarding.illustrations');
  const titleSize = compact ? 25 : pageWidth >= 480 ? 31 : 28;

  return (
    <View style={[styles.page, { width: pageWidth }]}>
      <ScrollView
        bounces={false}
        contentContainerStyle={styles.pageScrollContent}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        style={styles.pageScroll}
      >
        {id === 'welcome' ? (
          <WelcomeSlide
            compact={compact}
            heroHeight={heroHeight}
            login={login}
            pageWidth={pageWidth}
            session={session}
            start={start}
            t={t}
            titleSize={titleSize}
          />
        ) : (
          <View style={styles.pageInner}>
            {id === 'business' ? (
              <BusinessHero art={art} compact={compact} height={heroHeight} />
            ) : null}
            {id === 'professionals' ? (
              <ProfessionalsHero art={art} compact={compact} height={heroHeight} />
            ) : null}

            <View style={styles.eyebrow}>
              <View style={styles.eyebrowDot} />
              <AppText color={colors.primary} style={styles.eyebrowText}>
                {copy.eyebrow}
              </AppText>
            </View>

            <AppText
              align="center"
              color={colors.primary}
              style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.22 }]}
            >
              {renderTitle(copy.title, slide.accent)}
            </AppText>

            <AppText align="center" color={colors.textSecondary} style={styles.subtitle}>
              {copy.subtitle}
            </AppText>

            <FeatureGrid
              icons={slide.icons}
              pageWidth={pageWidth}
              points={copy.points.slice(0, 4)}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function WelcomeSlide({ compact, heroHeight, login, pageWidth, session, start, t, titleSize }) {
  const copy = t('flow.welcome');
  const footnote = t('home.heroFootnote');
  const [footnoteLead, ...footnoteRest] = footnote.split('. ');
  const footnoteTail = footnoteRest.join('. ');

  return (
    <View style={styles.pageInner}>
      <HeroCard
        compact={compact}
        height={heroHeight}
        image={require('../../../assets/slide-3.jpg')}
      >
        <View style={styles.welcomeHeroRow}>
          <View style={styles.welcomeHeroCopy}>
            {compact ? null : (
              <View style={styles.welcomeHeroBadge}>
                <View style={styles.liveDot} />
                <AppText color={MINT_SOFT} style={styles.liveText}>
                  {t('onboarding.illustrations.allInOneView')}
                </AppText>
              </View>
            )}
            <AppText color={colors.inverse} style={styles.welcomeLead}>
              {footnoteLead}
            </AppText>
            {footnoteTail ? (
              <AppText color={MINT_SOFT} style={styles.welcomeTail}>
                {footnoteTail}
              </AppText>
            ) : null}
          </View>
        </View>
      </HeroCard>

      <View style={[styles.eyebrowWelcome, compact && styles.eyebrowWelcomeCompact]}>
        <View style={styles.eyebrowDot} />
        <AppText color={colors.primary} style={styles.eyebrowText}>
          {t('home.brandCaption')}
        </AppText>
      </View>

      <AppText
        align="center"
        color={colors.primary}
        style={[
          styles.title,
          compact && styles.titleCompact,
          { fontSize: titleSize, lineHeight: titleSize * 1.22 },
        ]}
      >
        {renderTitle(copy.title, 'grow')}
      </AppText>

      <AppText
        align="center"
        color={colors.textSecondary}
        style={[styles.subtitle, compact && styles.subtitleCompact]}
      >
        {copy.subtitle}
      </AppText>

      <View style={[styles.benefitList, compact && styles.benefitListCompact]}>
        {welcomeBenefits.map((benefit, index) => {
          const tint = featureTints[index % featureTints.length];
          return (
            <View
              key={benefit.icon}
              style={[styles.benefitRow, compact && styles.benefitRowCompact]}
            >
              <View style={[styles.benefitIcon, { backgroundColor: tint.bg }]}>
                <AppIcon name={benefit.icon} size={19} color={tint.icon} />
              </View>
              <View style={styles.benefitCopy}>
                <AppText color={colors.primary} numberOfLines={1} style={styles.benefitTitle}>
                  {t(`flow.welcome.benefits.${index + 1}.title`)}
                </AppText>
                {compact ? null : (
                  <AppText
                    color={colors.textSecondary}
                    numberOfLines={2}
                    style={styles.benefitDescription}
                  >
                    {t(`flow.welcome.benefits.${index + 1}.description`)}
                  </AppText>
                )}
              </View>
            </View>
          );
        })}
      </View>

      <View style={[styles.ctaGroup, compact && styles.ctaGroupCompact]}>
        <Pressable
          accessibilityRole="button"
          onPress={start}
          style={({ pressed }) => [
            styles.primaryButton,
            compact && styles.primaryButtonCompact,
            pressed && styles.buttonPressed,
          ]}
        >
          <LinearGradient
            colors={['#14523F', '#0B3B2E']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <AppText color={colors.inverse} style={styles.primaryButtonText}>
            {session ? copy.continue : copy.getStarted}
          </AppText>
          <AppIcon name="arrow-right" size={20} color={colors.inverse} />
        </Pressable>

        {!session ? (
          <Pressable
            accessibilityRole="button"
            onPress={login}
            style={({ pressed }) => [
              styles.secondaryButton,
              compact && styles.secondaryButtonCompact,
              pressed && styles.secondaryButtonPressed,
            ]}
          >
            <AppText color={colors.primary} style={styles.secondaryButtonText}>
              {copy.haveAccount}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function renderTitle(title, accent) {
  if (!accent || !title.includes(accent)) return title;
  const [before, after] = title.split(accent);
  return (
    <>
      {before}
      <Text style={styles.titleAccent}>{accent}</Text>
      {after}
    </>
  );
}

function FeatureGrid({ icons, pageWidth, points }) {
  const tileWidth = Math.floor((pageWidth - 10) / 2);

  return (
    <View style={styles.featureGrid}>
      {points.map((point, index) => {
        const tint = featureTints[index % featureTints.length];
        return (
          <View key={point} style={[styles.featureTile, { width: tileWidth }]}>
            <View style={[styles.featureIcon, { backgroundColor: tint.bg }]}>
              <AppIcon name={icons[index]} size={18} color={tint.icon} />
            </View>
            <AppText color={colors.primary} numberOfLines={2} style={styles.featureText}>
              {point}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const SLIDE_ONE_ASPECT = 2098 / 749;

function HeroCard({ compact, height, children, image }) {
  const [cardWidth, setCardWidth] = useState(0);

  return (
    <View
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        if (width !== cardWidth) setCardWidth(width);
      }}
      style={[
        styles.heroCard,
        image && styles.heroCardImage,
        { height, padding: compact ? 14 : 16 },
      ]}
    >
      {image ? (
        <>
          {cardWidth > 0 ? (
            <Image
              accessibilityIgnoresInvertColors
              fadeDuration={0}
              resizeMode="cover"
              source={image}
              style={[
                styles.heroBackgroundImage,
                {
                  height,
                  width: height * SLIDE_ONE_ASPECT,
                  left: cardWidth - height * SLIDE_ONE_ASPECT,
                },
              ]}
            />
          ) : null}
          <LinearGradient
            colors={['rgba(2,30,22,0.94)', 'rgba(2,30,22,0.72)', 'rgba(2,30,22,0.22)']}
            locations={[0, 0.52, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(2,30,22,0.45)', 'rgba(2,30,22,0)', 'rgba(2,30,22,0.35)']}
            locations={[0, 0.4, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <>
          <LinearGradient
            colors={['#175845', '#0B3B2E']}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.95, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={styles.heroOrbLarge} />
          <View pointerEvents="none" style={styles.heroOrbSmall} />
        </>
      )}
      {children}
    </View>
  );
}

function HeroHeader({ icon, label }) {
  return (
    <View style={styles.heroHeader}>
      <View style={styles.heroIcon}>
        <AppIcon name={icon} size={18} color={colors.inverse} />
      </View>
      <View style={styles.heroHeaderText}>
        <AppText color={colors.inverse} style={styles.heroLabel}>
          {label}
        </AppText>
      </View>
    </View>
  );
}

function BusinessHero({ art, compact, height }) {
  const [chartWidth, setChartWidth] = useState(0);
  const bars = [0.32, 0.46, 0.68, 0.78, 1];
  const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug'];
  const chartHeight = compact ? 46 : 56;
  const lastIndex = bars.length - 1;
  const points = chartWidth
    ? bars.map((ratio, index) => ({
        x: (chartWidth * index) / lastIndex,
        y: 6 + (chartHeight - 14) * (1 - ratio),
      }))
    : [];

  return (
    <View style={styles.heroArea}>
      <HeroCard
        compact={compact}
        height={height}
        image={require('../../../assets/slide-1.jpg')}
      >
        <HeroHeader icon="briefcase-outline" label={art.profileVisits} />

        <View style={styles.heroMetricRow}>
          <AppText
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            numberOfLines={1}
            color={colors.inverse}
            style={[styles.heroMetric, compact && styles.heroMetricCompact]}
          >
            +28%
          </AppText>
          <View style={styles.trendPill}>
            <AppIcon name="trending-up" size={13} color={colors.primary} />
            <AppText color={colors.primary} style={styles.trendText}>
              {art.thisMonth}
            </AppText>
          </View>
        </View>

        <View>
          <View
            onLayout={(event) => setChartWidth(event.nativeEvent.layout.width)}
            style={[styles.chart, { height: chartHeight }]}
          >
            <LinearGradient
              colors={['rgba(143,227,190,0)', 'rgba(143,227,190,0.22)']}
              style={styles.chartGlow}
            />
            {points.slice(0, -1).map((point, index) => {
              const next = points[index + 1];
              const dx = next.x - point.x;
              const dy = next.y - point.y;
              const length = Math.sqrt(dx * dx + dy * dy);
              const angle = `${(Math.atan2(dy, dx) * 180) / Math.PI}deg`;
              return (
                <View
                  key={`segment-${index}`}
                  style={[
                    styles.chartLine,
                    {
                      width: length,
                      left: (point.x + next.x - length) / 2,
                      top: (point.y + next.y) / 2 - 1.5,
                      transform: [{ rotate: angle }],
                    },
                  ]}
                />
              );
            })}
            {points.map((point, index) => {
              const size = index === lastIndex ? 14 : 9;
              return (
                <View
                  key={`point-${index}`}
                  style={[
                    styles.chartDot,
                    {
                      width: size,
                      height: size,
                      left: point.x - size / 2,
                      top: point.y - size / 2,
                    },
                    index === lastIndex && styles.chartDotActive,
                  ]}
                />
              );
            })}
          </View>
          <View style={styles.chartMonths}>
            {months.map((month) => (
              <AppText key={month} color="rgba(255,255,255,0.62)" style={styles.chartMonth}>
                {month}
              </AppText>
            ))}
          </View>
        </View>
      </HeroCard>

      <View style={styles.proofPill}>
        <View style={styles.proofAvatars}>
          <View style={[styles.proofAvatar, { backgroundColor: colors.primaryMuted }]}>
            <AppIcon name="account" size={11} color={colors.primary} />
          </View>
          <View
            style={[
              styles.proofAvatar,
              styles.proofAvatarOverlap,
              { backgroundColor: colors.successBorder },
            ]}
          >
            <AppIcon name="account" size={11} color={colors.success} />
          </View>
          <View
            style={[
              styles.proofAvatar,
              styles.proofAvatarOverlap,
              { backgroundColor: colors.primary },
            ]}
          >
            <AppIcon name="account" size={11} color={colors.inverse} />
          </View>
        </View>
        <View style={styles.proofTextCol}>
          <AppText style={styles.proofLabel}>{art.newConnections}</AppText>
          <View style={styles.proofRow}>
            <AppText style={styles.proofValue}>+12</AppText>
            <AppText style={styles.proofWeek}>{art.thisWeek}</AppText>
          </View>
        </View>
      </View>
    </View>
  );
}

function ProfessionalsHero({ art, compact, height }) {
  return (
    <View style={styles.heroArea}>
      <HeroCard
        compact={compact}
        height={height}
        image={require('../../../assets/slide-2.jpg')}
      >
        <HeroHeader icon="account-multiple-outline" label={art.newConnections} />

        <View style={styles.proBody}>
          <View style={styles.proMetric}>
            <AppText
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              numberOfLines={1}
              color={colors.inverse}
              style={[styles.heroMetric, compact && styles.heroMetricCompact]}
            >
              +12
            </AppText>
            <View style={styles.trendPill}>
              <AppIcon name="trending-up" size={13} color={colors.primary} />
              <AppText color={colors.primary} style={styles.trendText}>
                {art.thisWeek}
              </AppText>
            </View>
          </View>

        </View>
      </HeroCard>

      <View style={styles.proofPill}>
        <View style={styles.proofDot} />
        <AppText color={colors.primary} style={styles.proofStrong}>
          {art.networkGrowingCaption}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#F4F9F6',
  },
  safeArea: {
    flex: 1,
  },
  orb: {
    position: 'absolute',
    borderRadius: radii.pill,
  },
  orbTop: {
    top: -120,
    right: -100,
    width: 300,
    height: 300,
    backgroundColor: 'rgba(18,128,92,0.08)',
  },
  orbBottom: {
    bottom: -110,
    left: -110,
    width: 260,
    height: 260,
    backgroundColor: 'rgba(11,59,46,0.07)',
  },
  shell: {
    flex: 1,
    alignSelf: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginBottom: spacing.sm + 2,
  },
  brandLockup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  brandMark: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.10)',
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  brandLogo: {
    width: 30,
    height: 30,
  },
  brandName: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  stepPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.12)',
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.78)',
  },
  stepText: {
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  progressTrack: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.lg - 2,
  },
  progressSegment: {
    flex: 1,
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(11,59,46,0.13)',
  },
  progressSegmentActive: {
    backgroundColor: colors.primary,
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
  pageScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  pageInner: {
    width: '100%',
  },
  heroArea: {
    marginBottom: spacing.lg + 4,
  },
  heroCard: {
    width: '100%',
    overflow: 'hidden',
    justifyContent: 'space-between',
    borderRadius: 26,
    backgroundColor: colors.primary,
    ...shadows.brand,
  },
  heroCardImage: {
    backgroundColor: '#031D15',
  },
  heroBackgroundImage: {
    position: 'absolute',
    top: 0,
  },
  heroOrbLarge: {
    position: 'absolute',
    top: -70,
    right: -50,
    width: 190,
    height: 190,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  heroOrbSmall: {
    position: 'absolute',
    bottom: -60,
    left: -40,
    width: 140,
    height: 140,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(143,227,190,0.08)',
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  heroIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroHeaderText: {
    flex: 1,
  },
  heroLabel: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    letterSpacing: 1.3,
    textTransform: 'uppercase',
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: MINT,
  },
  liveText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  heroMetricRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  proBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  proMetric: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.sm,
  },
  heroMetric: {
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -1.6,
  },
  heroMetricCompact: {
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1.2,
  },
  trendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xxs,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: MINT_SOFT,
  },
  trendText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  chart: {
    position: 'relative',
    width: '100%',
  },
  chartGlow: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: '72%',
  },
  chartLine: {
    position: 'absolute',
    height: 3,
    borderRadius: radii.pill,
    backgroundColor: MINT,
  },
  chartDot: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: MINT,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  chartDotActive: {
    borderWidth: 3,
    borderColor: MINT,
    backgroundColor: '#FFFFFF',
  },
  chartMonths: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xxs,
  },
  chartMonth: {
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  proofPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 36,
    marginTop: -18,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: 6,
    zIndex: 2,
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.10)',
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  proofAvatars: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  proofAvatar: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
    borderRadius: radii.pill,
  },
  proofAvatarOverlap: {
    marginLeft: -7,
  },
  proofTextCol: {
    gap: 1,
  },
  proofLabel: {
    color: colors.muted,
    fontSize: 8.5,
    lineHeight: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  proofRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  proofValue: {
    color: colors.primary,
    fontSize: 15,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  proofWeek: {
    color: colors.success,
    fontSize: 9.5,
    lineHeight: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  proofDot: {
    width: 7,
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.success,
  },
  proofStrong: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  welcomeHeroRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  welcomeHeroCopy: {
    flex: 1,
    justifyContent: 'center',
    gap: 6,
    maxWidth: '62%',
  },
  welcomeHeroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginBottom: 2,
    paddingHorizontal: spacing.sm + 1,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  welcomeLead: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  welcomeTail: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  eyebrow: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: radii.pill,
    backgroundColor: colors.successSoft,
  },
  eyebrowWelcome: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: radii.pill,
    backgroundColor: colors.successSoft,
  },
  eyebrowWelcomeCompact: {
    marginTop: spacing.sm,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.success,
  },
  eyebrowText: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  title: {
    marginTop: spacing.md,
    color: colors.primary,
    fontWeight: '800',
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  titleCompact: {
    marginTop: spacing.sm,
  },
  titleAccent: {
    color: colors.success,
  },
  subtitle: {
    alignSelf: 'center',
    maxWidth: 420,
    marginTop: spacing.sm,
    fontSize: 14.5,
    lineHeight: 21,
    paddingHorizontal: spacing.xs,
  },
  subtitleCompact: {
    marginTop: spacing.xs,
  },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: spacing.lg,
  },
  featureTile: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 1,
    paddingHorizontal: spacing.md - 2,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.10)',
    borderRadius: 18,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  featureIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  featureText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 16.5,
    fontWeight: '600',
  },
  benefitList: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  benefitListCompact: {
    marginTop: spacing.sm,
  },
  benefitRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.10)',
    borderRadius: 18,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  benefitRowCompact: {
    minHeight: 44,
    paddingVertical: spacing.xs,
    borderRadius: 16,
  },
  benefitIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  benefitCopy: {
    flex: 1,
  },
  benefitTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  benefitDescription: {
    marginTop: 1,
    fontSize: 11.5,
    lineHeight: 15.5,
  },
  ctaGroup: {
    gap: spacing.sm,
    marginTop: spacing.md + 2,
  },
  ctaGroupCompact: {
    marginTop: spacing.sm,
  },
  primaryButton: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    overflow: 'hidden',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    ...shadows.brand,
  },
  primaryButtonCompact: {
    height: 46,
  },
  buttonPressed: {
    opacity: 0.9,
  },
  primaryButtonText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  secondaryButton: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(11,59,46,0.16)',
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  secondaryButtonCompact: {
    height: 44,
  },
  secondaryButtonPressed: {
    backgroundColor: colors.primarySoft,
  },
  secondaryButtonText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  footer: {
    paddingTop: spacing.sm + 2,
  },
  dragTrack: {
    position: 'relative',
    width: '100%',
    height: 64,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    ...shadows.brand,
  },
  dragButtonLabel: {
    position: 'absolute',
    top: 0,
    right: 66,
    bottom: 0,
    left: 66,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragButtonTitle: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  dragButtonHint: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  dragDestination: {
    position: 'absolute',
    top: 6,
    right: 6,
    zIndex: 1,
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  dragDestinationPressed: {
    backgroundColor: 'rgba(255,255,255,0.24)',
  },
  dragChevrons: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 2,
  },
  dragChevronOverlap: {
    marginLeft: -12,
  },
  dragHandle: {
    position: 'absolute',
    top: 6,
    left: 6,
    zIndex: 2,
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
});
