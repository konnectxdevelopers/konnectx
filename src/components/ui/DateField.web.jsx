import { StyleSheet, View } from 'react-native';
import AppIcon from './AppIcon';
import AppPressable from './AppPressable';
import AppText from './AppText';
import { colors, radii, spacing } from '../../theme/tokens';
import { parseDateOnly } from '../../utils/dateOnly';

export default function DateField({
  label,
  value,
  onChange,
  placeholder = 'Select date',
  helper,
  error,
  containerStyle,
  minimumDate,
  maximumDate,
  allowClear = true,
}) {
  return (
    <View style={containerStyle}>
      {label ? (
        <AppText variant="label" color={colors.textSecondary} style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <View style={[styles.field, error && styles.fieldError]}>
        <input
          aria-label={label || placeholder}
          max={parseDateOnly(maximumDate) ? maximumDate : undefined}
          min={parseDateOnly(minimumDate) ? minimumDate : undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder={placeholder}
          style={styles.input}
          type="date"
          value={parseDateOnly(value) ? value : ''}
        />
        {allowClear && parseDateOnly(value) ? (
          <AppPressable
            accessibilityLabel={`Clear ${label || 'date'}`}
            hitSlop={8}
            onPress={() => onChange('')}
            style={styles.clearButton}
          >
            <AppIcon name="close-circle-outline" size={18} color={colors.muted} />
          </AppPressable>
        ) : null}
      </View>
      {error || helper ? (
        <AppText
          variant="caption"
          color={error ? colors.danger : colors.subtle}
          style={styles.helpText}
        >
          {error || helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: spacing.xs },
  field: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  fieldError: { borderColor: colors.danger },
  input: {
    boxSizing: 'border-box',
    flex: 1,
    width: '100%',
    minWidth: 0,
    height: 48,
    paddingHorizontal: spacing.md,
    border: 'none',
    borderRadius: radii.md,
    backgroundColor: 'transparent',
    color: colors.text,
    fontSize: 15,
    outlineStyle: 'none',
  },
  clearButton: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  helpText: { marginTop: spacing.xs },
});
