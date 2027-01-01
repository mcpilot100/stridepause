import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

const C = { text: '#F2F5EE', muted: '#8A9483', red: '#E5484D', redDim: '#7A2629' };

/** How long "Stop & save" must be held, so taps from a pocket can't end a run. */
export const HOLD_MS = 2000;
/** A finger drifting this far off the button (running, sweaty hands) still counts as holding. */
const DRIFT = { top: 60, bottom: 60, left: 60, right: 60 };

/** A button that only fires after being held for HOLD_MS. Letting go early cancels it. */
export function HoldButton({
  label,
  holdingLabel,
  hint,
  disabled,
  onHold,
  onHoldingChange,
}: {
  label: string;
  holdingLabel: string;
  hint: string;
  disabled?: boolean;
  onHold: () => void;
  /** Lets the screen stop scrolling while held, since a scroll would cancel the hold. */
  onHoldingChange: (holding: boolean) => void;
}) {
  const [holding, setHolding] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    progress.stopAnimation();
    progress.setValue(0);
    setHolding(false);
    onHoldingChange(false);
  }, [progress, onHoldingChange]);

  // Never fire, or leave the screen unable to scroll, after the button is gone.
  useEffect(() => reset, [reset]);

  const begin = () => {
    reset();
    setHolding(true);
    onHoldingChange(true);
    Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    timer.current = setTimeout(() => {
      reset();
      onHold();
    }, HOLD_MS);
  };

  return (
    <View>
      <Pressable
        disabled={disabled}
        onPressIn={begin}
        onPressOut={reset}
        pressRetentionOffset={DRIFT}
        accessibilityRole="button"
        accessibilityHint={hint}
        style={[st.button, disabled && { opacity: 0.7 }]}
      >
        <Animated.View style={[st.fill, { transform: [{ scaleX: progress }] }]} />
        <Text style={st.text}>{holding ? holdingLabel : label}</Text>
      </Pressable>
      <Text style={st.hint}>{hint}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  button: {
    marginTop: 24,
    borderRadius: 999,
    paddingVertical: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.red,
    overflow: 'hidden',
  },
  fill: { ...StyleSheet.absoluteFill, backgroundColor: C.redDim, transformOrigin: 'left' },
  text: { color: C.text, fontSize: 16, fontWeight: '700' },
  hint: { color: C.muted, fontSize: 12, marginTop: 8, textAlign: 'center' },
});
