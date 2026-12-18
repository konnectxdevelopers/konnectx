import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const VEIL_COLORS = ['rgba(255,255,255,0.94)', 'rgba(255,255,255,0.76)', 'rgba(255,255,255,0.62)'];
const VEIL_LOCATIONS = [0, 0.55, 1];

/**
 * Full-bleed artwork behind a screen's content.
 *
 * The image is sized from the window plus the safe-area insets so it always
 * overflows past the bottom edge instead of leaving a gap between the artwork
 * and the bottom of the screen.
 *
 * Pass `veil` to lay a soft frosted wash over the artwork so text and cards
 * never fight with the illustration underneath.
 *
 * Render it as the first child of the screen root, before the content.
 */
export default function ScreenBackdrop({
  resizeMode = 'cover',
  source,
  style,
  veil = false,
  veilColors = VEIL_COLORS,
  veilLocations = VEIL_LOCATIONS,
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const frame = {
    width,
    height: height + insets.top + insets.bottom,
    top: 0,
    left: 0,
  };

  if (!veil) {
    return (
      <Image
        pointerEvents="none"
        resizeMode={resizeMode}
        source={source}
        style={[styles.image, frame, style]}
      />
    );
  }

  return (
    <View pointerEvents="none" style={[styles.image, frame, style]}>
      <Image resizeMode={resizeMode} source={source} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={veilColors}
        locations={veilLocations}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  image: {
    position: 'absolute',
  },
});
