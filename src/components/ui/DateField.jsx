import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import AppIcon from './AppIcon';
import AppPressable from './AppPressable';
import AppText from './AppText';
import { colors, radii, spacing } from '../../theme/tokens';
import { formatDateOnly, parseDateOnly } from '../../utils/dateOnly';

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
  const [pickerVisible, setPickerVisible] = useState(false);
  const selectedDate = parseDateOnly(value);
  const date = selectedDate || parseDateOnly(minimumDate) || new Date();
  const minimum = parseDateOnly(minimumDate) || undefined;
  const maximum = parseDateOnly(maximumDate) || undefined;

  const handleChange = (_, selected) => {
    if (selected) onChange(formatDateOnly(selected));
  };

  const openPicker = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: date,
        mode: 'date',
        display: 'calendar',
        minimumDate: minimum,
        maximumDate: maximum,
        onValueChange: handleChange,
      });
      return;
    }
    setPickerVisible(true);
  };

  return (
    <View style={containerStyle}>
      {label ? (
        <AppText variant="label" color={colors.textSecondary} style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <View style={[styles.field, error && styles.fieldError]}>
        <AppPressable
          accessibilityRole="button"
          accessibilityLabel={`${label || 'Date'}: ${selectedDate ? value : placeholder}`}
          onPress={openPicker}
          style={styles.dateButton}
        >
          <AppText color={selectedDate ? colors.text : colors.muted} variant="body">
            {selectedDate ? value : placeholder}
          </AppText>
          <AppIcon name="calendar-month-outline" size={20} color={colors.muted} />
        </AppPressable>
        {allowClear && selectedDate ? (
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
      {pickerVisible ? (
        <View style={styles.picker}>
          <View style={styles.pickerHeader}>
            <AppText variant="label" color={colors.text}>Select date</AppText>
            <AppPressable accessibilityRole="button" onPress={() => setPickerVisible(false)}>
              <AppText variant="label" color={colors.primary}>Done</AppText>
            </AppPressable>
          </View>
          <DateTimePicker
            display="inline"
            maximumDate={maximum}
            minimumDate={minimum}
            mode="date"
            onDismiss={() => setPickerVisible(false)}
            onValueChange={handleChange}
            value={date}
          />
        </View>
      ) : null}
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
  dateButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  clearButton: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  picker: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
  },
  helpText: { marginTop: spacing.xs },
});
