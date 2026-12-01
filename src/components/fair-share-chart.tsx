import { JSX, useState } from "react";
import { type LayoutChangeEvent, Text, View } from "react-native";
import { Line, Rect, Svg, Text as SvgText } from "react-native-svg";

import { type FairShare, formatPercent } from "@/lib/fair-share";
import { createThemedStyles, type Palette, useTheme } from "@/lib/theme";

type Props = {
  shares: readonly FairShare[];
};

/** Room for the member names left of the plot. */
const PLOT_LEFT = 64;
/** Room so the 100% tick label is not clipped. */
const PLOT_RIGHT = 14;
/** Room above the first member's bars. */
const PLOT_TOP = 6;
/** Room for the x tick labels under the plot. */
const PLOT_BOTTOM = 24;
/** Height of one bar. */
const BAR_HEIGHT = 14;
/** Space between a member's two bars. */
const BAR_GAP = 4;
/** Height of one member's band: two bars plus padding. */
const ROW_HEIGHT = BAR_HEIGHT * 2 + BAR_GAP + 16;
/** Rows of room the plot always keeps, so the rotated axis title fits. */
const MIN_ROWS = 2;
/** Width reserved for a bar's text label. */
const LABEL_WIDTH = 92;
/** Width of the rotated y-axis title column. */
const Y_TITLE_WIDTH = 18;
/** Tick label size. */
const TICK_FONT = 11;
/** X-axis ticks, in percent. */
const TICKS = [0, 25, 50, 75, 100];

/** The two bars each member has. */
type BarKind = "consumed" | "paid";

/**
 * Colors of the two bars in the active theme.
 * @param palette Active palette
 * @returns Fill color per bar kind
 */
function barColors(palette: Palette): Record<BarKind, string> {
  return { consumed: palette.accent, paid: palette.text };
}

/**
 * Height of the graph for a group of this size: one band per member.
 * @param memberCount Number of members shown
 * @returns Height in points, including tick labels
 */
export function fairShareChartHeight(memberCount: number): number {
  return PLOT_TOP + Math.max(memberCount, MIN_ROWS) * ROW_HEIGHT + PLOT_BOTTOM;
}

/**
 * Horizontal bar graph of each member's share of the group's expenses. The
 * y-axis is labeled "group members" and the x-axis "percent 0-100"; each
 * member has a "consumed" bar and a "paid" bar. Grows taller with the group.
 * @param root0 Chart props
 * @param root0.shares One entry per member, from `buildFairShare`
 * @returns JSX element
 */
export function FairShareChart({ shares }: Props): JSX.Element {
  const styles = useStyles();
  const palette = useTheme();
  const [width, setWidth] = useState(0);

  const chartHeight = fairShareChartHeight(shares.length);
  const plotWidth = Math.max(width - PLOT_LEFT - PLOT_RIGHT, 1);
  const plotBottom = chartHeight - PLOT_BOTTOM;

  const xOf = (percent: number): number =>
    PLOT_LEFT + (Math.min(Math.max(percent, 0), 100) / 100) * plotWidth;
  const rowTop = (index: number): number => PLOT_TOP + index * ROW_HEIGHT + 8;
  const barTop = (index: number, kind: BarKind): number =>
    rowTop(index) + (kind === "consumed" ? 0 : BAR_HEIGHT + BAR_GAP);

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  /**
   * Text label for one bar, beside the bar or inside its end when there is no
   * room to the right.
   * @param share The member's row
   * @param index The member's position
   * @param kind Which bar
   * @returns JSX element
   */
  const barLabel = (share: FairShare, index: number, kind: BarKind) => {
    const percent = kind === "consumed" ? share.consumedPercent : share.paidPercent;
    const end = xOf(percent);
    const inside = end + 4 + LABEL_WIDTH > width;
    return (
      <Text
        key={`label-${kind}-${share.userId}`}
        testID={`fair-share-${kind}-${share.userId}`}
        numberOfLines={1}
        style={[
          styles.barLabel,
          inside
            ? { left: end - 4 - LABEL_WIDTH, textAlign: "right", color: palette.card }
            : { left: end + 4 },
          { top: barTop(index, kind) },
        ]}
      >
        {`${kind} ${formatPercent(percent)}`}
      </Text>
    );
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <View style={[styles.yTitleColumn, { height: plotBottom }]}>
          <Text style={[styles.yTitle, { width: plotBottom }]} numberOfLines={1}>
            group members
          </Text>
        </View>

        <View
          style={[styles.plot, { height: chartHeight }]}
          onLayout={handleLayout}
          testID="fair-share-chart"
          accessibilityLabel={`Percent of expenses consumed and paid: ${shares
            .map(
              (s) =>
                `${s.name} consumed ${formatPercent(s.consumedPercent)}, paid ${formatPercent(s.paidPercent)}`
            )
            .join("; ")}`}
        >
          {width > 0 ? (
            <>
              <Svg width={width} height={chartHeight}>
                {TICKS.map((tick) => (
                  <Line
                    key={`grid-${tick}`}
                    x1={xOf(tick)}
                    x2={xOf(tick)}
                    y1={PLOT_TOP}
                    y2={plotBottom}
                    stroke={palette.border}
                    strokeWidth={1}
                  />
                ))}
                {TICKS.map((tick) => (
                  <SvgText
                    key={`xtick-${tick}`}
                    x={xOf(tick)}
                    y={chartHeight - 6}
                    fontSize={TICK_FONT}
                    fill={palette.muted}
                    textAnchor="middle"
                  >
                    {String(tick)}
                  </SvgText>
                ))}
                {shares.flatMap((share, index) =>
                  (["consumed", "paid"] as const).map((kind) => (
                    <Rect
                      key={`bar-${kind}-${share.userId}`}
                      x={PLOT_LEFT}
                      y={barTop(index, kind)}
                      width={
                        xOf(kind === "consumed" ? share.consumedPercent : share.paidPercent) -
                        PLOT_LEFT
                      }
                      height={BAR_HEIGHT}
                      rx={3}
                      fill={barColors(palette)[kind]}
                    />
                  ))
                )}
              </Svg>

              {shares.map((share, index) => (
                <Text
                  key={`name-${share.userId}`}
                  testID={`fair-share-name-${share.userId}`}
                  numberOfLines={1}
                  style={[
                    styles.name,
                    { top: rowTop(index) + BAR_HEIGHT + BAR_GAP / 2 - 8 },
                  ]}
                >
                  {share.name}
                </Text>
              ))}
              {shares.flatMap((share, index) => [
                barLabel(share, index, "consumed"),
                barLabel(share, index, "paid"),
              ])}
            </>
          ) : null}
        </View>
      </View>

      <Text style={styles.xTitle}>percent 0-100</Text>
    </View>
  );
}

/**
 * Styles for the fair-share chart.
 */
const useStyles = createThemedStyles((palette) => ({
  wrapper: { gap: 6 },
  row: { flexDirection: "row" },
  yTitleColumn: {
    width: Y_TITLE_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  yTitle: {
    textAlign: "center",
    fontSize: 12,
    color: palette.muted,
    transform: [{ rotate: "-90deg" }],
  },
  plot: { flex: 1 },
  name: {
    position: "absolute",
    left: 0,
    width: PLOT_LEFT - 8,
    textAlign: "right",
    fontSize: 13,
    fontWeight: "600",
    color: palette.text,
  },
  barLabel: {
    position: "absolute",
    width: LABEL_WIDTH,
    height: BAR_HEIGHT,
    lineHeight: BAR_HEIGHT,
    fontSize: TICK_FONT,
    fontWeight: "600",
    color: palette.text,
  },
  xTitle: {
    fontSize: 12,
    color: palette.muted,
    textAlign: "center",
    marginLeft: Y_TITLE_WIDTH + PLOT_LEFT,
  },
}));
