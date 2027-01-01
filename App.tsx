import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { HoldButton } from './src/components/HoldButton';
import { RunDetail, runMovingMs } from './src/components/RunDetail';
import { SwipeToDelete } from './src/components/SwipeToDelete';
import { TreadmillCard } from './src/components/TreadmillCard';
import { VoiceSettings } from './src/components/VoiceSettings';
import { DEFAULT_SETTINGS, loadSettings, updateSettings, type Settings } from './src/settings';
import { say } from './src/speech';
import { movingMsAt, pausedMsAt } from './src/tracking/cues';
import {
  ensurePermissions,
  isTracking,
  startTracking,
  stopTracking,
} from './src/tracking/controller';
import { formatDuration, formatPace, metersToMiles, totalDistanceM } from './src/tracking/geo';
import { deleteRun, getActiveRun, getRunHistory, tickSteps } from './src/tracking/runStore';
import { currentCadence } from './src/tracking/treadmill';
import type { ActiveRun, RunMode, SavedRun } from './src/tracking/types';

const C = {
  bg: '#0B0F0A',
  card: '#12170F',
  border: '#232B1F',
  text: '#F2F5EE',
  muted: '#8A9483',
  lime: '#B8F04A',
  amber: '#F5B841',
};

type Tab = 'settings' | 'history';

export default function App() {
  return (
    <SafeAreaProvider>
      <RunScreen />
    </SafeAreaProvider>
  );
}

function RunScreen() {
  const [run, setRun] = useState<ActiveRun | null>(null);
  const [tracking, setTracking] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [history, setHistory] = useState<SavedRun[]>([]);
  const [openRun, setOpenRun] = useState<SavedRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('settings');
  // True while holding Stop or swiping a run, so the page can't scroll and cancel it.
  const [gesturing, setGesturing] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  const reloadSettings = useCallback(() => loadSettings().then(setSettings), []);
  const setMode = (runMode: RunMode) => {
    setSettings({ ...settings, runMode });
    updateSettings({ runMode });
  };

  const refresh = useCallback(async () => {
    // Treadmill: read the step counter now too, so the screen stays live between
    // background heartbeats. Any cue that falls due here is spoken like any other.
    await tickSteps()
      .then((phrases) => phrases.forEach((p) => say(p)))
      .catch(() => undefined);
    const [active, on] = await Promise.all([getActiveRun(), isTracking()]);
    setRun(active);
    setTracking(on && !!active);
    setNow(Date.now());
    return active;
  }, []);

  useEffect(() => {
    refresh();
    reloadSettings();
    getRunHistory().then(setHistory);
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, [refresh, reloadSettings]);

  const onStart = async () => {
    setBusy(true);
    try {
      const mode = settings.runMode;
      const perm = await ensurePermissions(mode);
      if (perm === 'motion-unavailable') {
        Alert.alert('No step counter', "This phone doesn't have a step counter, so treadmill mode can't measure distance.");
        return;
      }
      if (perm === 'motion-denied') {
        Alert.alert(
          'Motion & Fitness needed',
          'Treadmill mode counts your steps to measure distance. Allow Motion & Fitness (iPhone) or Physical activity (Android) for StridePause.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      if (perm !== 'ok') {
        Alert.alert(
          'Location needed',
          perm === 'background-denied'
            ? 'To keep tracking when the app is minimized, set Location to "Always" (iPhone) or "Allow all the time" (Android).'
            : mode === 'treadmill'
              ? 'Treadmill mode ignores GPS, but location access is what keeps StridePause running when the app is minimized.'
              : 'StridePause needs your location to track your run.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      await startTracking(mode, settings.strideM);
      await refresh();
    } catch (e) {
      Alert.alert('Could not start tracking', String(e));
    } finally {
      setBusy(false);
    }
  };

  const onStop = async () => {
    setBusy(true);
    try {
      await stopTracking();
      await refresh();
      setHistory(await getRunHistory());
    } finally {
      setBusy(false);
    }
  };

  const onDelete = (r: SavedRun) => {
    Alert.alert(
      'Delete this run?',
      `${formatRunDate(r)}, ${metersToMiles(r.distanceM).toFixed(2)} mi. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            deleteRun(r.id)
              .then(setHistory)
              .catch((e) => Alert.alert('Could not delete run', String(e))),
        },
      ],
    );
  };

  const points = run?.points ?? [];
  const distanceM = run?.distanceM ?? totalDistanceM(points);
  const moving = run ? movingMsAt(run, now) : 0;
  const pausedMs = run ? pausedMsAt(run, now) : 0;
  const isPaused = tracking && !!run?.paused;
  const lastFix = points.length ? points[points.length - 1] : null;
  const lastFixAge = lastFix ? Math.max(0, Math.round((now - lastFix.t) / 1000)) : null;
  // While a run is going, show the mode of that run; otherwise the selected mode.
  const treadmill = (tracking && run ? run.mode : settings.runMode) === 'treadmill';
  const cadence = treadmill && run ? currentCadence(run, now) : null;
  const steps = run?.countedSteps ?? 0;

  if (openRun)
    return (
      <RunDetail
        run={openRun}
        onBack={() => {
          setOpenRun(null);
          reloadSettings();
        }}
        onChange={(r) => {
          setOpenRun(r);
          setHistory((h) => h.map((x) => (x.id === r.id ? r : x)));
        }}
      />
    );

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={s.content} scrollEnabled={!gesturing}>
        <Text style={s.eyebrow}>STRIDE</Text>
        <Text style={s.title}>Today's run</Text>

        <View style={[s.seg, tracking && { opacity: 0.5 }]}>
          {(['outdoor', 'treadmill'] as const).map((m) => {
            const on = (tracking && run ? run.mode ?? 'outdoor' : settings.runMode) === m;
            return (
              <Pressable
                key={m}
                disabled={tracking || busy}
                onPress={() => setMode(m)}
                style={[s.segItem, on && { backgroundColor: C.lime }]}
              >
                <Text style={[s.segText, on && { color: C.bg }]}>
                  {m === 'outdoor' ? 'OUTDOOR' : 'TREADMILL'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={s.statusRow}>
          <View
            style={[s.dot, { backgroundColor: isPaused ? C.amber : tracking ? C.lime : C.muted }]}
          />
          <Text style={[s.statusText, isPaused && { color: C.amber }]}>
            {!tracking
              ? 'READY'
              : isPaused
                ? 'AUTO-PAUSED'
                : treadmill
                  ? steps > 0
                    ? 'COUNTING STEPS'
                    : 'WAITING FOR STEPS'
                  : lastFixAge == null || lastFixAge > 10
                    ? 'WAITING FOR GPS'
                    : 'TRACKING'}
          </Text>
        </View>

        <View style={s.ring}>
          <Text style={s.pace}>{formatPace(moving, distanceM)}</Text>
          <Text style={s.ringLabel}>AVG PACE / MI</Text>
          {treadmill && tracking ? (
            <Text style={s.cadence}>
              {cadence != null ? `${cadence} spm` : '– spm'} · {steps.toLocaleString()} steps
            </Text>
          ) : null}
        </View>

        <View style={s.stats}>
          <Stat label="DISTANCE" value={metersToMiles(distanceM).toFixed(2)} />
          <Stat label="MOVING" value={formatDuration(moving)} />
          <Stat label="PAUSED" value={formatDuration(pausedMs)} />
        </View>

        {tracking ? (
          <HoldButton
            label={busy ? 'Saving…' : 'Hold to stop & save'}
            holdingLabel="Keep holding…"
            hint="Press and hold for 2 seconds"
            disabled={busy}
            onHold={onStop}
            onHoldingChange={setGesturing}
          />
        ) : (
          <Pressable
            disabled={busy}
            onPress={onStart}
            style={({ pressed }) => [s.button, (pressed || busy) && { opacity: 0.7 }]}
          >
            <Text style={s.buttonText}>Start run</Text>
          </Pressable>
        )}

        <View style={s.tabs} accessibilityRole="tablist">
          {(['settings', 'history'] as const).map((k) => (
            <Pressable
              key={k}
              onPress={() => setTab(k)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === k }}
              style={[s.tab, tab === k && s.tabOn]}
            >
              <Text style={[s.tabText, tab === k && { color: C.text }]}>
                {k === 'settings' ? 'Settings' : 'History'}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Hidden rather than unmounted, so the switches don't flash their defaults on return. */}
        <View style={tab !== 'settings' && { display: 'none' }}>
          {treadmill && !tracking ? (
            <View style={{ marginBottom: 20 }}>
              <TreadmillCard settings={settings} />
            </View>
          ) : null}
          <VoiceSettings locked={tracking} />
        </View>

        {tab === 'history' ? (
          <>
            <Text style={s.hint}>
              {history.length === 0
                ? 'No saved runs yet.'
                : tracking
                  ? 'Deleting is off while a run is going.'
                  : 'Tap a run for details. Slide it right to delete.'}
            </Text>
            {history.map((r) => (
              <SwipeToDelete
                key={r.id}
                enabled={!tracking}
                onDelete={() => onDelete(r)}
                onSwipingChange={setGesturing}
              >
                <Pressable
                  onPress={() => setOpenRun(r)}
                  style={({ pressed }) => [s.historyRow, pressed && { backgroundColor: C.border }]}
                >
                  <Text style={s.historyDate}>
                    {formatRunDate(r)}
                    {r.mode === 'treadmill' ? '  ·  TREADMILL' : ''}
                  </Text>
                  <Text style={s.historyMain}>
                    {metersToMiles(r.distanceM).toFixed(2)} mi ·{' '}
                    {formatDuration(runMovingMs(r))} · {formatPace(runMovingMs(r), r.distanceM)}/mi
                  </Text>
                  <Text style={s.chevron}>›</Text>
                </Pressable>
              </SwipeToDelete>
            ))}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function formatRunDate(r: SavedRun): string {
  return new Date(r.startedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const mono = { fontVariant: ['tabular-nums' as const] };

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 48 },
  eyebrow: { color: C.muted, fontSize: 11, letterSpacing: 2, fontWeight: '600' },
  title: { color: C.text, fontSize: 24, fontWeight: '700', marginTop: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 8 },
  statusText: { color: C.muted, fontSize: 11, letterSpacing: 2, fontWeight: '600' },
  ring: {
    alignSelf: 'center',
    width: 240,
    height: 240,
    borderRadius: 120,
    borderWidth: 6,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  pace: { color: C.text, fontSize: 56, fontWeight: '700', ...mono },
  ringLabel: { color: C.muted, fontSize: 11, letterSpacing: 2, marginTop: 6 },
  cadence: { color: C.lime, fontSize: 13, marginTop: 10, ...mono },
  seg: {
    flexDirection: 'row',
    marginTop: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    padding: 3,
  },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999 },
  segText: { color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 },
  stats: {
    flexDirection: 'row',
    marginTop: 24,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    backgroundColor: C.card,
  },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 16 },
  statValue: { color: C.text, fontSize: 20, fontWeight: '700', ...mono },
  statLabel: { color: C.muted, fontSize: 10, letterSpacing: 1.5, marginTop: 4 },
  button: {
    marginTop: 24,
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: 'center',
    backgroundColor: C.lime,
  },
  buttonText: { color: '#0B0F0A', fontSize: 16, fontWeight: '700' },
  tabs: {
    flexDirection: 'row',
    marginTop: 28,
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    marginBottom: -1,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabOn: { borderBottomColor: C.lime },
  tabText: { color: C.muted, fontSize: 15, fontWeight: '700' },
  hint: { color: C.muted, fontSize: 12, textAlign: 'center' },
  historyRow: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  historyDate: { color: C.muted, fontSize: 11, letterSpacing: 1 },
  historyMain: { color: C.text, fontSize: 15, marginTop: 4, ...mono },
  chevron: { position: 'absolute', right: 16, top: 18, color: C.muted, fontSize: 22 },
});
