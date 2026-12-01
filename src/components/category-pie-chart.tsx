import { JSX, useState } from "react";
import { Text, View } from "react-native";
import { Circle, G, Path, Svg } from "react-native-svg";

import { ScalePressable } from "@/components/scale-pressable";
import type { ReceiptCategory } from "@/lib/receipt-category";
import { formatCents } from "@/lib/receipt-form";
import type { CategoryBreakdown } from "@/lib/spending-breakdown";
import { createThemedStyles, useIsDark, useTheme } from "@/lib/theme";

type Props = {
  breakdown: CategoryBreakdown;
};

/**
 * Fixed color per category in light mode. The first three are the first
 * three slots of the dataviz reference palette, the only three that stay
 * distinguishable in every pairing (including color-vision deficiency);
 * Miscellaneous is the "Other" slot, so it is neutral gray. Colors follow
 * the category, never its rank, and every slice is also named in the legend.
 */
export const LIGHT_CATEGORY_COLORS: Record<ReceiptCategory, string> = {
  groceries: "#257de0",
  dining: "#f47230",
  transportation: "#00b894",
  miscellaneous: "#9a9a9a",
};

/**
 * The same hues stepped for the dark card surface, validated against it
 * rather than flipped automatically.
 */
export const DARK_CATEGORY_COLORS: Record<ReceiptCategory, string> = {
  groceries: "#338ced",
  dining: "#e76624",
  transportation: "#00a888",
  miscellaneous: "#8a8580",
};

/** Width and height of the donut. */
const SIZE = 168;
/** Outer radius of the ring. */
const OUTER = 80;
/** Inner radius of the ring (the hole). */
const INNER = 52;
/** Surface-colored gap drawn between slices. */
const GAP_STROKE = 2;

/**
 * Point on a circle around the chart's center, starting at 12 o'clock and
 * going clockwise.
 * @param radius Circle radius
 * @param fraction Position around the circle, 0-1
 * @returns x and y
 */
function pointAt(radius: number, fraction: number): { x: number; y: number } {
  const angle = fraction * 2 * Math.PI - Math.PI / 2;
  return {
    x: SIZE / 2 + radius * Math.cos(angle),
    y: SIZE / 2 + radius * Math.sin(angle),
  };
}

/**
 * SVG path for one ring segment between two fractions of the circle.
 * @param start Start fraction, 0-1
 * @param end End fraction, 0-1 (less than a full turn from `start`)
 * @returns Path data
 */
function segmentPath(start: number, end: number): string {
  const large = end - start > 0.5 ? 1 : 0;
  const o0 = pointAt(OUTER, start);
  const o1 = pointAt(OUTER, end);
  const i1 = pointAt(INNER, end);
  const i0 = pointAt(INNER, start);
  return (
    `M${o0.x},${o0.y} A${OUTER},${OUTER} 0 ${large} 1 ${o1.x},${o1.y} ` +
    `L${i1.x},${i1.y} A${INNER},${INNER} 0 ${large} 0 ${i0.x},${i0.y} Z`
  );
}

/**
 * Donut chart of the percent of money spent per category, with a legend
 * that names every category with its percent and amount. Tapping a slice or
 * a legend row shows that category in the middle; tapping it again shows
 * the total.
 * @param root0 Chart props
 * @param root0.breakdown Spending per category (total must be above 0)
 * @returns JSX element
 */
export function CategoryPieChart({ breakdown }: Props): JSX.Element {
  const styles = useStyles();
  const palette = useTheme();
  const colors = useIsDark() ? DARK_CATEGORY_COLORS : LIGHT_CATEGORY_COLORS;
  const [selected, setSelected] = useState<ReceiptCategory | null>(null);
  const toggle = (category: ReceiptCategory) =>
    setSelected((current) => (current === category ? null : category));

  const filled = breakdown.slices.filter((s) => s.totalCents > 0);
  const active = breakdown.slices.find((s) => s.category === selected) ?? null;

  let cursor = 0;
  const segments = filled.map((slice) => {
    const start = cursor;
    cursor += slice.totalCents / breakdown.totalCents;
    return { slice, start, end: cursor };
  });

  return (
    <View style={styles.wrapper}>
      <View
        style={styles.donut}
        testID="category-pie-chart"
        accessibilityLabel={`Percent of money spent by category: ${breakdown.slices
          .map((s) => `${s.label} ${s.percent}%`)
          .join(", ")}`}
      >
        <Svg width={SIZE} height={SIZE}>
          {segments.length === 1 ? (
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={(OUTER + INNER) / 2}
              stroke={colors[segments[0].slice.category]}
              strokeWidth={OUTER - INNER}
              fill="none"
              onPress={() => toggle(segments[0].slice.category)}
            />
          ) : (
            <G>
              {segments.map(({ slice, start, end }) => (
                <Path
                  key={slice.category}
                  d={segmentPath(start, end)}
                  fill={colors[slice.category]}
                  stroke={palette.card}
                  strokeWidth={GAP_STROKE}
                  strokeLinejoin="round"
                  opacity={active && active.category !== slice.category ? 0.35 : 1}
                  onPress={() => toggle(slice.category)}
                />
              ))}
            </G>
          )}
        </Svg>
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.centerValue} testID="category-center-value">
            {active ? `${active.percent}%` : formatCents(breakdown.totalCents)}
          </Text>
          <Text style={styles.centerLabel} testID="category-center-label">
            {active ? active.label : "Total"}
          </Text>
        </View>
      </View>

      <View style={styles.legend}>
        {breakdown.slices.map((slice) => (
          <ScalePressable
            haptic="select"
            key={slice.category}
            testID={`category-row-${slice.category}`}
            accessibilityRole="button"
            accessibilityState={{ selected: active?.category === slice.category }}
            onPress={() => toggle(slice.category)}
            style={[
              styles.legendRow,
              active?.category === slice.category ? styles.legendRowActive : null,
            ]}
          >
            <View
              style={[
                styles.swatch,
                { backgroundColor: colors[slice.category] },
              ]}
            />
            <Text style={styles.legendLabel}>{slice.label}</Text>
            <Text style={styles.legendPercent}>{`${slice.percent}%`}</Text>
            <Text style={styles.legendAmount}>{formatCents(slice.totalCents)}</Text>
          </ScalePressable>
        ))}
      </View>
    </View>
  );
}

/**
 * Styles for the category pie chart.
 */
const useStyles = createThemedStyles((palette) => ({
  wrapper: { gap: 14 },
  donut: { width: SIZE, height: SIZE, alignSelf: "center" },
  center: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  centerValue: { fontSize: 20, fontWeight: "800", color: palette.text },
  centerLabel: { fontSize: 12, color: palette.muted },
  legend: { gap: 2 },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  legendRowActive: { backgroundColor: palette.surface },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  legendLabel: { flex: 1, fontSize: 15, color: palette.text },
  legendPercent: {
    width: 44,
    textAlign: "right",
    fontSize: 15,
    fontWeight: "700",
    color: palette.text,
  },
  legendAmount: {
    width: 84,
    textAlign: "right",
    fontSize: 15,
    color: palette.muted,
  },
}));
