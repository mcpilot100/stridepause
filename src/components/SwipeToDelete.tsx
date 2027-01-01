import { useRef, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';

/** Dragging the row this far right, then letting go, asks to delete it. */
const TRIGGER_PX = 90;
const MAX_PX = 140;

/** Wraps a list row: slide it right to reveal Delete, let go to call `onDelete`. */
export function SwipeToDelete({
  children,
  enabled,
  onDelete,
  onSwipingChange,
}: {
  children: ReactNode;
  enabled: boolean;
  /** Should confirm before deleting; the row slides back either way. */
  onDelete: () => void;
  /** Lets the list stop scrolling during a swipe, since a scroll would cancel it. */
  onSwipingChange: (swiping: boolean) => void;
}) {
  const x = useRef(new Animated.Value(0)).current;
  // The pan responder is created once, so it reads the current props from here.
  const props = useRef({ enabled, onDelete, onSwipingChange });
  props.current = { enabled, onDelete, onSwipingChange };

  const pan = useRef(
    PanResponder.create({
      // Only take clearly sideways drags to the right; taps and scrolling pass through.
      onMoveShouldSetPanResponder: (_, g) =>
        props.current.enabled &&
        g.numberActiveTouches === 1 &&
        g.dx > 8 &&
        g.dx > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: () => props.current.onSwipingChange(true),
      onPanResponderMove: (_, g) => x.setValue(Math.min(Math.max(g.dx, 0), MAX_PX)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_, g) => {
        settle();
        if (g.dx >= TRIGGER_PX && props.current.enabled) props.current.onDelete();
      },
      onPanResponderTerminate: () => settle(),
    }),
  ).current;

  function settle() {
    props.current.onSwipingChange(false);
    Animated.spring(x, { toValue: 0, bounciness: 0, useNativeDriver: true }).start();
  }

  return (
    <View
      style={st.wrap}
      accessibilityActions={enabled ? [{ name: 'delete', label: 'Delete run' }] : []}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'delete' && enabled) onDelete();
      }}
      {...pan.panHandlers}
    >
      <View style={st.behind}>
        <Text style={st.text}>Delete</Text>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { marginTop: 10, borderRadius: 14, overflow: 'hidden' },
  behind: {
    // Inset by a hair so no red shows around a resting row's rounded corners.
    position: 'absolute',
    top: 1,
    bottom: 1,
    left: 1,
    right: 1,
    borderRadius: 14,
    backgroundColor: '#E5484D',
    justifyContent: 'center',
    paddingLeft: 20,
  },
  text: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
