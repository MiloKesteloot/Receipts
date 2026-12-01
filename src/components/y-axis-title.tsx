import { JSX } from "react";
import { Text, View } from "react-native";

import { createThemedStyles } from "@/lib/theme";

type Props = {
  title: string;
  /** Height of the axis the title runs along, in points. */
  length: number;
};

/** Width of the column the rotated title sits in, beside the chart. */
export const Y_AXIS_TITLE_WIDTH = 18;

/**
 * A y-axis title rotated to read bottom-to-top beside a chart.
 *
 * The rotation is applied to a wrapper as wide as the axis is tall, not to the
 * `Text` itself: on web, a one-line `Text` is capped at its parent's width
 * before the transform runs, so a rotated `Text` inside the narrow column was
 * cut down to its first letter ("m…").
 * @param root0 Title props
 * @param root0.title Axis title, e.g. "money spent"
 * @param root0.length Height of the axis, in points
 * @returns JSX element
 */
export function YAxisTitle({ title, length }: Props): JSX.Element {
  const styles = useStyles();
  return (
    <View style={[styles.column, { height: length }]}>
      <View
        style={[
          styles.rotated,
          {
            width: length,
            left: (Y_AXIS_TITLE_WIDTH - length) / 2,
            top: (length - Y_AXIS_TITLE_WIDTH) / 2,
          },
        ]}
      >
        <Text style={styles.text} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </View>
  );
}

/**
 * Styles for the y-axis title.
 */
const useStyles = createThemedStyles((palette) => ({
  column: { width: Y_AXIS_TITLE_WIDTH, overflow: "visible" },
  rotated: {
    position: "absolute",
    height: Y_AXIS_TITLE_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-90deg" }],
  },
  text: { fontSize: 12, color: palette.muted, textAlign: "center" },
}));
