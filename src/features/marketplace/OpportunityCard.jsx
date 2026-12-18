import { StyleSheet, View } from 'react-native';
import { AppIcon, AppPressable, AppText } from '../../components/ui';
import { colors, radii, shadows, spacing } from '../../theme/tokens';

const LOGO_TINTS = [
  { bg: '#E6F4EC', fg: '#0B3B2E' },
  { bg: '#E8F0FB', fg: '#1E4B8F' },
  { bg: '#FBF0E0', fg: '#8A5A12' },
  { bg: '#EFEAFB', fg: '#4B3A8F' },
  { bg: '#FBEAF0', fg: '#8F2A4B' },
];

function formatMoneyRange(min, max, currency = 'INR') {
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  const fmt = (value) => `${symbol}${Number(value).toLocaleString('en-IN')}`;
  if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}`;
  if (min != null) return `From ${fmt(min)}`;
  return `Up to ${fmt(max)}`;
}

export function jobSalaryLabel(job) {
  if (!job || job.salaryUndisclosed || (job.salaryMin == null && job.salaryMax == null)) {
    return null;
  }
  return formatMoneyRange(job.salaryMin, job.salaryMax, job.currency);
}

export function projectBudgetLabel(project) {
  if (!project) return 'Budget not disclosed';
  const { budgetMin, budgetMax, budget, currency, budgetType } = project;
  if (budgetMin != null || budgetMax != null) {
    return formatMoneyRange(budgetMin ?? budgetMax, budgetMax ?? budgetMin, currency);
  }
  if (budget != null) return formatMoneyRange(budget, budget, currency);
  return budgetType === 'negotiable' ? 'Negotiable budget' : 'Budget not disclosed';
}

function titleCase(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
    .trim();
}

function experienceLabel(job) {
  if (job.experienceRequired) return job.experienceRequired;
  if (job.experienceMin == null && job.experienceMax == null) return null;
  if (job.experienceMin != null && job.experienceMax != null) {
    return `${job.experienceMin}–${job.experienceMax} years experience`;
  }
  return job.experienceMin != null
    ? `${job.experienceMin}+ years experience`
    : `Up to ${job.experienceMax} years experience`;
}

function postedLabel(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (diffDays <= 0) {
    const hours = Math.max(1, Math.floor((now.getTime() - date.getTime()) / 3600000));
    return `Posted ${hours}h ago`;
  }
  if (diffDays === 1) return 'Posted 1d ago';
  if (diffDays < 30) return `Posted ${diffDays}d ago`;
  return `Posted ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

function tintFor(name) {
  const code = String(name || 'K').trim().charCodeAt(0) || 75;
  return LOGO_TINTS[code % LOGO_TINTS.length];
}

/**
 * Compact Explore result card for Jobs and Freelance Projects, styled after
 * a job-board listing row: logo tile, title, organisation line with rating,
 * icon meta rows and a subtle posted time. Tapping the card opens the detail
 * screen where saving/applying lives.
 */
export default function OpportunityCard({ item, type = 'job', onPress }) {
  const isJob = type === 'job';
  const orgName = (isJob ? item.employerName : item.clientName) || (isJob ? 'Employer' : 'Client');
  const rating = item.employerRating ?? item.ratingAvg ?? item.rating ?? null;
  const tint = tintFor(orgName);
  const initial = String(orgName).trim().charAt(0).toUpperCase() || (isJob ? 'J' : 'P');
  const workMode = titleCase(item.workMode);
  const location = item.location || (String(item.workMode || '').includes('remote') ? 'Remote' : null);
  const headline = workMode && location && workMode.toLowerCase() === String(location).toLowerCase()
    ? workMode
    : [workMode, location].filter(Boolean).join(' · ');
  const secondMeta = isJob
    ? experienceLabel(item) || titleCase(item.employmentType)
    : item.deadline
      ? `Apply by ${String(item.deadline).slice(0, 10)}`
      : titleCase(item.budgetType);
  const compensation = isJob ? jobSalaryLabel(item) : projectBudgetLabel(item);
  const posted = postedLabel(item.createdAt);

  return (
    <View style={styles.card}>
      <AppPressable
        accessibilityRole="button"
        onPress={onPress}
        scaleTo={0.985}
        style={styles.press}
      >
        {isJob ? (
          <View style={[styles.logoTile, { backgroundColor: tint.bg }]}>
            <AppText style={[styles.logoLetter, { color: tint.fg }]}>{initial}</AppText>
          </View>
        ) : (
          <View style={[styles.logoTile, { backgroundColor: tint.bg }]}>
            <AppIcon color={tint.fg} name="rocket-launch-outline" size={22} />
          </View>
        )}

        <View style={styles.content}>
          <AppText numberOfLines={2} style={styles.title} variant="h4">
            {item.title}
          </AppText>

          <View style={styles.orgRow}>
            <AppText
              color={colors.primary}
              numberOfLines={1}
              style={styles.orgName}
              variant="label"
            >
              {orgName}
            </AppText>
            {rating != null && Number(rating) > 0 ? (
              <View style={styles.rating}>
                <AppIcon color={colors.star} name="star" size={13} />
                <AppText color={colors.textSecondary} variant="micro">
                  {Number(rating).toFixed(1)}
                </AppText>
              </View>
            ) : null}
          </View>

          {headline ? (
            <View style={styles.metaRow}>
              <AppIcon color={colors.muted} name="map-marker-outline" size={14} />
              <AppText color={colors.textSecondary} numberOfLines={1} style={styles.metaText} variant="caption">
                {headline}
              </AppText>
            </View>
          ) : null}

          {secondMeta ? (
            <View style={styles.metaRow}>
              <AppIcon
                color={colors.muted}
                name={isJob ? 'briefcase-outline' : 'calendar-clock-outline'}
                size={14}
              />
              <AppText color={colors.textSecondary} numberOfLines={1} style={styles.metaText} variant="caption">
                {secondMeta}
              </AppText>
            </View>
          ) : null}

          {compensation ? (
            <View style={styles.metaRow}>
              <AppIcon color={colors.primary} name="cash" size={14} />
              <AppText color={colors.primary} numberOfLines={1} style={styles.metaText} variant="label">
                {compensation}
              </AppText>
            </View>
          ) : null}

          {posted ? (
            <AppText color={colors.muted} style={styles.posted} variant="micro">
              {posted}
            </AppText>
          ) : null}
        </View>

        <AppIcon color={colors.subtle} name="chevron-right" size={18} />
      </AppPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    ...shadows.sm,
  },
  press: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + 2,
    padding: spacing.md,
  },
  logoTile: {
    width: 46,
    height: 46,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetter: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
  },
  content: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    letterSpacing: -0.2,
  },
  orgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  orgName: {
    flexShrink: 1,
    fontWeight: '700',
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    flex: 1,
    minWidth: 0,
  },
  posted: {
    marginTop: 2,
  },
});
