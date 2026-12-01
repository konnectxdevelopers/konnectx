import { StyleSheet, View } from 'react-native';
import AppPressable from './AppPressable';
import AppText from './AppText';
import { colors, radii, spacing } from '../../theme/tokens';

const OPTIONS = [
  { value: 'in_app', label: 'In app' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
];

export default function ContactPreferencePicker({ value, onChange }) {
  return (
    <View style={styles.container}>
      <AppText variant="label" color={colors.text}>Preferred reply method</AppText>
      <View style={styles.options}>
        {OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <AppPressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.option, selected && styles.selected]}
            >
              <AppText variant="caption" color={selected ? colors.inverse : colors.textSecondary}>
                {option.label}
              </AppText>
            </AppPressable>
          );
        })}
      </View>
      <AppText variant="caption" color={colors.muted}>
        Your email and phone number are not shared with the listing owner.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  option: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.primary, borderColor: colors.primary },
});
