import { Platform, StyleSheet, Text } from 'react-native';
import { colors, typography } from '../../theme/tokens';

function textContent(children) {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(textContent).join('');
  if (children?.props?.children !== undefined) return textContent(children.props.children);
  return '';
}

function isIndicText(children) {
  return /[\u0900-\u097F\u0C00-\u0C7F]/.test(textContent(children));
}

/**
 * Typographic primitive. Every piece of text in the app flows through this
 * component so scale, colour and rhythm stay consistent across screens.
 */
export default function AppText({
  variant = 'body',
  color = colors.text,
  align,
  weight,
  size,
  style,
  children,
  ...props
}) {
  const token = typography.variants[variant] || typography.variants.body;
  const indicText = isIndicText(children) && Platform.OS === 'android';
  const resolvedStyle = StyleSheet.flatten([
    token,
    { color },
    align && { textAlign: align },
    weight && { fontWeight: weight },
    size && { fontSize: size },
    style,
  ]);
  const indicStyle = indicText ? {
    includeFontPadding: true,
    paddingVertical: 2,
    lineHeight: Math.max(
      resolvedStyle?.lineHeight || (resolvedStyle?.fontSize || 14) * 1.35,
      (resolvedStyle?.fontSize || 14) + 8
    ),
  } : null;

  return (
    <Text
      {...props}
      style={[
        styles.base,
        token,
        { color },
        align && { textAlign: align },
        weight && { fontWeight: weight },
        size && { fontSize: size },
        style,
        indicStyle,
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: {
    fontFamily: typography.fontFamily,
    includeFontPadding: true,
    textAlignVertical: 'center',
    // Keep Android's font padding available for scripts with tall top marks
    // (for example Telugu and Devanagari), instead of clipping their extents.
  },
});
