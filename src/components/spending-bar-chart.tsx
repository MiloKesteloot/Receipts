import { JSX, useState } from "react";
import {
  type LayoutChangeEvent,
  Text,
  View,
} from "react-native";
import { Line, Path, Rect, Svg, Text as SvgText } from "react-native-svg";

import { ScalePressable } from "@/components/scale-pressable";
import { formatAxisDollars, niceTicks } from "@/lib/chart-scale";
import { formatCents } from "@/lib/receipt-form";
import type { PeriodBar } from "@/lib/spending-trends";
import { createThemedStyles, useTheme } from "@/lib/theme";

type Props = {
  bars: readonly PeriodBar[];
  /** X-axis title, e.g. "month". */
  xTitle: string;
};

/** Height of the drawing area, including tick labels. */
const CHART_HEIGHT = 200;
/** Room for the y tick labels left of the plot. */
const PLOT_LEFT = 44;
/** Room so the last label is not clipped. */
const PLOT_RIGHT = 14;
/** Room above the top grid line. */
const PLOT_TOP = 10;
/** Room for the x tick labels under the plot. */
const PLOT_BOTTOM = 24;
/** Width of the rotated y-axis title column. */
const Y_TITLE_WIDTH = 18;
/** Tick label size. */
const TICK_FONT = 11;
/** Room one x label needs so neighbors never collide. */
const MIN_LABEL_SPACING = 48;
/** Corner radius of a bar's top end. */
const BAR_RADIUS = 4;

/**
 * Path for a bar with rounded top corners and a square base on the axis.
 * @param x Left edge
 * @param y Top edge
 * @param width Bar width
 * @param base Y of the axis
 * @returns SVG path data
 */
function barPath(x: number, y: number, width: number, base: number): string {
  const r = Math.min(BAR_RADIUS, width / 2, base - y);
  return (
    `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} ` +
    `H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${base} Z`
  );
}

/**
 * Vertical bar graph of money spent per period. The y-axis is labeled
 * "money spent" and the x-axis with `xTitle`. Tapping a bar shows its full
 * label and amount above the graph (the latest period is shown at first).
 * @param root0 Chart props
 * @param root0.bars One bar per period, oldest first (at least one)
 * @param root0.xTitle X-axis title
 * @returns JSX element
 */
export function SpendingBarChart({ bars, xTitle }: Props): JSX.Element {
  const styles = useStyles();
  const palette = useTheme();
  const [width, setWidth] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const selectedIndex = bars.findIndex((b) => b.key === selectedKey);
  const activeIndex = selectedIndex >= 0 ? selectedIndex : bars.length - 1;
  const active = bars[activeIndex];

  const ticks = niceTicks(Math.max(...bars.map((b) => b.totalCents)));
  const yMax = ticks[ticks.length - 1];

  const plotWidth = Math.max(width - PLOT_LEFT - PLOT_RIGHT, 1);
  const plotHeight = CHART_HEIGHT - PLOT_TOP - PLOT_BOTTOM;
  const base = PLOT_TOP + plotHeight;
  const slot = plotWidth / bars.length;
  const gap = Math.max(2, slot * 0.3);
  const barWidth = Math.max(slot - gap, 1);

  const yOf = (cents: number): number => base - (cents / yMax) * plotHeight;
  const slotLeft = (i: number): number => PLOT_LEFT + i * slot;

  // Label every `step`-th bar, counting back from the latest one.
  const step = Math.max(
    1,
    Math.ceil(bars.length / Math.max(1, Math.floor(plotWidth / MIN_LABEL_SPACING)))
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  return (
    <View style={styles.wrapper}>
      <Text style={styles.readout} testID="trends-readout">
        <Text style={styles.readoutLabel}>{active.fullLabel}</Text>
        {"  "}
        <Text style={styles.readoutAmount}>{formatCents(active.totalCents)}</Text>
      </Text>

      <View style={styles.row}>
        <View style={styles.yTitleColumn}>
          <Text style={styles.yTitle} numberOfLines={1}>
            money spent
          </Text>
        </View>

        <View
          style={styles.plot}
          onLayout={handleLayout}
          testID="spending-bar-chart"
          accessibilityLabel={`Money spent by ${xTitle}: ${bars
            .map((b) => `${b.fullLabel} ${formatCents(b.totalCents)}`)
            .join(", ")}`}
        >
          {width > 0 ? (
            <>
              <Svg width={width} height={CHART_HEIGHT}>
                <Rect
                  x={slotLeft(activeIndex)}
                  y={PLOT_TOP}
                  width={slot}
                  height={plotHeight}
                  fill={palette.bg}
                />
                {ticks.map((tick) => (
                  <Line
                    key={`grid-${tick}`}
                    x1={PLOT_LEFT}
                    x2={width - PLOT_RIGHT}
                    y1={yOf(tick)}
                    y2={yOf(tick)}
                    stroke={palette.border}
                    strokeWidth={1}
                  />
                ))}
                {ticks.map((tick) => (
                  <SvgText
                    key={`ytick-${tick}`}
                    x={PLOT_LEFT - 6}
                    y={yOf(tick) + 4}
                    fontSize={TICK_FONT}
                    fill={palette.muted}
                    textAnchor="end"
                  >
                    {formatAxisDollars(tick)}
                  </SvgText>
                ))}
                {bars.map((bar, i) =>
                  bar.totalCents > 0 ? (
                    <Path
                      key={`bar-${bar.key}`}
                      d={barPath(
                        slotLeft(i) + gap / 2,
                        yOf(bar.totalCents),
                        barWidth,
                        base
                      )}
                      fill={palette.accent}
                    />
                  ) : null
                )}
                {bars.map((bar, i) =>
                  (bars.length - 1 - i) % step === 0 ? (
                    <SvgText
                      key={`xtick-${bar.key}`}
                      x={slotLeft(i) + slot / 2}
                      y={CHART_HEIGHT - 6}
                      fontSize={TICK_FONT}
                      fill={palette.muted}
                      textAnchor="middle"
                    >
                      {bar.label}
                    </SvgText>
                  ) : null
                )}
              </Svg>

              {bars.map((bar, i) => (
                <ScalePressable
                  haptic="select"
                  key={`hit-${bar.key}`}
                  testID={`spending-bar-${bar.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${bar.fullLabel}: ${formatCents(bar.totalCents)}`}
                  onPress={() => setSelectedKey(bar.key)}
                  style={[
                    styles.hit,
                    { left: slotLeft(i), width: slot, height: plotHeight },
                  ]}
                />
              ))}
            </>
          ) : null}
        </View>
      </View>

      <Text style={styles.xTitle}>{xTitle}</Text>
    </View>
  );
}

/**
 * Styles for the spending bar chart.
 */
const useStyles = createThemedStyles((palette) => ({
  wrapper: { gap: 6 },
  readout: { fontSize: 14, color: palette.muted },
  readoutLabel: { color: palette.muted, fontWeight: "600" },
  readoutAmount: { color: palette.text, fontWeight: "700" },
  row: { flexDirection: "row" },
  yTitleColumn: {
    width: Y_TITLE_WIDTH,
    height: CHART_HEIGHT - PLOT_BOTTOM,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  yTitle: {
    width: CHART_HEIGHT - PLOT_BOTTOM,
    textAlign: "center",
    fontSize: 12,
    color: palette.muted,
    transform: [{ rotate: "-90deg" }],
  },
  plot: { flex: 1, height: CHART_HEIGHT },
  hit: { position: "absolute", top: PLOT_TOP },
  xTitle: {
    fontSize: 12,
    color: palette.muted,
    textAlign: "center",
    marginLeft: Y_TITLE_WIDTH + PLOT_LEFT,
  },
}));
