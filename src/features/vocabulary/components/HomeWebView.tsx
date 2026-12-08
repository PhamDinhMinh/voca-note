import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Maximize2, Minimize2 } from 'lucide-react-native';
import { WebView } from 'react-native-webview';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { Button } from '../../../shared/components/Button';
import { IconButton } from '../../../shared/components/IconButton';
import {
  allowCrossOriginIsolation,
  originOf,
} from '../../../shared/native/webViewIsolation';

// The package's default generic (P = undefined) collapses props to `never`
// under current TypeScript; pinning P keeps the real prop types.
const Web = WebView<object>;
type WebHandle = WebView<object>;

export interface HomeWebViewProps {
  url: string;
  /** Fills the screen; the parent hides everything else. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  bottomInset?: number;
}

/** The page set by HOME_WEBVIEW_URL, embedded on the home screen. */
export function HomeWebView({
  url,
  expanded = false,
  onToggleExpanded,
  bottomInset = 0,
}: HomeWebViewProps) {
  const ref = useRef<WebHandle>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  // The embedded page decodes camera video with WASM threads, which need
  // SharedArrayBuffer; WebView only allows it for allowlisted origins.
  useEffect(() => {
    const origin = originOf(url);
    if (!origin) return;
    allowCrossOriginIsolation([origin])
      .then(ok => {
        if (ok === false)
          console.warn(
            '[HomeWebView] cross-origin isolation is not supported here',
          );
      })
      .catch(err =>
        console.warn(
          '[HomeWebView] could not allow cross-origin isolation',
          err,
        ),
      );
  }, [url]);

  const reload = () => {
    setFailed(null);
    ref.current?.reload();
  };

  return (
    <View
      style={[
        styles.frame,
        expanded && [styles.frameExpanded, { marginBottom: bottomInset }],
      ]}
      testID="home-webview"
    >
      <Web
        ref={ref}
        source={{ uri: url }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        // Lets Chrome DevTools (chrome://inspect) attach in dev builds.
        webviewDebuggingEnabled={__DEV__}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={e =>
          setFailed(e.nativeEvent.description || 'Could not load the page.')
        }
        onHttpError={e => setFailed(`HTTP ${e.nativeEvent.statusCode}`)}
      />
      {loading && !failed ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : null}
      {failed ? (
        <View style={[styles.overlay, styles.error]}>
          <AppText variant="caption" color={colors.danger}>
            {failed}
          </AppText>
          <Button label="Reload" variant="ghost" compact onPress={reload} />
        </View>
      ) : null}
      {onToggleExpanded ? (
        <View style={styles.toggle}>
          <IconButton
            icon={expanded ? Minimize2 : Maximize2}
            label={expanded ? 'Exit full screen' : 'Full screen'}
            onPress={onToggleExpanded}
            testID="home-webview-toggle"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    marginBottom: spacing.md,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  frameExpanded: {
    marginHorizontal: -spacing.xl,
    borderRadius: 0,
    borderWidth: 0,
  },
  toggle: {
    position: 'absolute',
    right: spacing.sm,
    bottom: spacing.sm,
    opacity: 0.9,
  },
  web: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    backgroundColor: colors.surface,
    gap: spacing.sm,
    padding: spacing.lg,
  },
});
