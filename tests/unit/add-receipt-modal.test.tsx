 

import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import type { ComponentProps } from "react";

import { AddReceiptModal } from "@/components/add-receipt-modal";
import type { ReceiptDraft } from "@/lib/receipt-form";

/**
 * Builds a save handler that records each draft it receives.
 * @param received Array that collects the drafts
 * @param message Error message to resolve with, or null for success
 * @returns A save handler for the modal
 */
function createSaver(
  received: ReceiptDraft[],
  message: string | null
): (draft: ReceiptDraft) => Promise<string | null> {
  return (draft) => {
    received.push(draft);
    return Promise.resolve(message);
  };
}

/**
 * A saved draft used to open the form in edit mode.
 */
const SAVED_DRAFT: ReceiptDraft = {
  store: "Costco",
  items: [{ id: "x", name: "Milk", price: "5" }],
  tax: "0.50",
  tip: "",
};

/**
 * Renders the modal open, with working no-op callbacks unless overridden.
 * @param props Optional prop overrides
 * @returns The Testing Library render result
 */
function renderModal(
  props: Partial<ComponentProps<typeof AddReceiptModal>> = {}
): ReturnType<typeof render> {
  return render(
    <AddReceiptModal
      visible
      onClose={jest.fn()}
      onSubmit={createSaver([], null)}
      onSaveDraft={createSaver([], null)}
      onDelete={() => Promise.resolve()}
      {...props}
    />
  );
}

describe("AddReceiptModal (US 2.1 Tasks 2 and 3)", () => {
  it("renders nothing while closed", async () => {
    const { queryByLabelText } = await renderModal({ visible: false });

    expect(queryByLabelText("Store")).toBeNull();
  });

  it("shows store, one item row, tax and tip when open", async () => {
    const { getByLabelText, queryByLabelText } = await renderModal();

    expect(getByLabelText("Store")).toBeTruthy();
    expect(getByLabelText("Item 1 name")).toBeTruthy();
    expect(getByLabelText("Item 1 price")).toBeTruthy();
    expect(getByLabelText("Tax")).toBeTruthy();
    expect(getByLabelText("Tip")).toBeTruthy();
    expect(queryByLabelText("Item 2 name")).toBeNull();
  });

  it("adds an item row", async () => {
    const { getByLabelText, findByLabelText } = await renderModal();

    await fireEvent.press(getByLabelText("Add item"));

    expect(await findByLabelText("Item 2 name")).toBeTruthy();
  });

  it("removes an item row", async () => {
    const { getByLabelText, findByLabelText, queryByLabelText } =
      await renderModal();

    await fireEvent.press(getByLabelText("Add item"));
    await findByLabelText("Item 2 name");
    await fireEvent.press(getByLabelText("Remove item 2"));

    expect(queryByLabelText("Item 2 name")).toBeNull();
    expect(queryByLabelText("Remove item 1")).toBeNull();
  });

  it("updates the total from items, tax and tip", async () => {
    const { getByLabelText, getByTestId, findByLabelText } =
      await renderModal();

    await fireEvent.changeText(getByLabelText("Item 1 price"), "10.00");
    await fireEvent.press(getByLabelText("Add item"));
    await fireEvent.changeText(await findByLabelText("Item 2 price"), "4.50");
    await fireEvent.changeText(getByLabelText("Tax"), "1.16");
    await fireEvent.changeText(getByLabelText("Tip"), "200");

    expect(getByTestId("receipt-total").props.children).toBe("$17.66");
  });

  it("shows a hint when an amount is not a number", async () => {
    // Only a scanned discount can still leave a non-number amount (US 4.6).
    const { findByText } = await renderModal({
      initialDraft: { ...SAVED_DRAFT, items: [{ id: "x", name: "Coupon", price: "-2.00" }] },
    });

    expect(
      await findByText("Check amounts: use numbers like 12.50.")
    ).toBeTruthy();
  });

  it("calls onClose when Close is pressed", async () => {
    const onClose = jest.fn();
    const { getByLabelText } = await renderModal({ onClose });

    await fireEvent.press(getByLabelText("Close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sends the entered receipt to onSubmit", async () => {
    const received: ReceiptDraft[] = [];
    const { getByLabelText } = await renderModal({
      onSubmit: createSaver(received, null),
    });

    await fireEvent.changeText(getByLabelText("Store"), "Costco");
    await fireEvent.changeText(getByLabelText("Item 1 name"), "Milk");
    await fireEvent.changeText(getByLabelText("Item 1 price"), "500");
    await fireEvent.press(getByLabelText("Submit receipt"));

    await waitFor(() => expect(received.length).toBe(1));
    expect(received[0].store).toBe("Costco");
    expect(received[0].items[0].name).toBe("Milk");
    expect(received[0].items[0].price).toBe("5.00");
  });

  it("sends the entered receipt to onSaveDraft, not onSubmit", async () => {
    const drafts: ReceiptDraft[] = [];
    const submits: ReceiptDraft[] = [];
    const { getByLabelText } = await renderModal({
      onSaveDraft: createSaver(drafts, null),
      onSubmit: createSaver(submits, null),
    });

    await fireEvent.changeText(getByLabelText("Store"), "Costco");
    await fireEvent.press(getByLabelText("Save draft"));

    await waitFor(() => expect(drafts.length).toBe(1));
    expect(submits.length).toBe(0);
  });

  it("clears the form after a successful save", async () => {
    const { getByLabelText } = await renderModal();

    await fireEvent.changeText(getByLabelText("Store"), "Costco");
    await fireEvent.press(getByLabelText("Submit receipt"));

    await waitFor(() => expect(getByLabelText("Store").props.value).toBe(""));
  });

  it("shows the error and keeps the form when a save fails", async () => {
    const { getByLabelText, findByText } = await renderModal({
      onSubmit: createSaver([], "Enter a store name."),
    });

    await fireEvent.changeText(getByLabelText("Item 1 name"), "Milk");
    await fireEvent.press(getByLabelText("Submit receipt"));

    expect(await findByText("Enter a store name.")).toBeTruthy();
    expect(getByLabelText("Item 1 name").props.value).toBe("Milk");
  });

    it("asks for confirmation before deleting", async () => {
    const onDelete = jest.fn(() => Promise.resolve());
    const { getByLabelText, findByText, findByLabelText } = await renderModal({
      onDelete,
    });

    await fireEvent.changeText(getByLabelText("Store"), "Costco");
    await fireEvent.press(getByLabelText("Delete receipt"));

    expect(
      await findByText("Press Confirm delete to discard this receipt.")
    ).toBeTruthy();
    expect(await findByLabelText("Confirm delete")).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
    expect(getByLabelText("Store").props.value).toBe("Costco");
  });

  it("clears the form and calls onDelete after Confirm delete", async () => {
    const onDelete = jest.fn(() => Promise.resolve());
    const { getByLabelText, findByLabelText } = await renderModal({
      onDelete,
    });

    await fireEvent.changeText(getByLabelText("Store"), "Costco");
    await fireEvent.press(getByLabelText("Delete receipt"));
    await fireEvent.press(await findByLabelText("Confirm delete"));

    await waitFor(() => expect(getByLabelText("Store").props.value).toBe(""));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("shows New receipt as the heading when there is no draft", async () => {
    const { findByText, queryByText } = await renderModal();

    expect(await findByText("New receipt")).toBeTruthy();
    expect(queryByText("Edit draft")).toBeNull();
  });

  it("opens prefilled when given a saved draft", async () => {
    const { getByLabelText, findByText } = await renderModal({
      initialDraft: SAVED_DRAFT,
    });

    expect(await findByText("Edit draft")).toBeTruthy();
    expect(getByLabelText("Store").props.value).toBe("Costco");
    expect(getByLabelText("Item 1 name").props.value).toBe("Milk");
    expect(getByLabelText("Item 1 price").props.accessibilityValue).toEqual({ text: "$5.00" });
    expect(getByLabelText("Tax").props.accessibilityValue).toEqual({ text: "$0.50" });
  });

  it("submits the edited values of a saved draft", async () => {
    const received: ReceiptDraft[] = [];
    const { getByLabelText } = await renderModal({
      initialDraft: SAVED_DRAFT,
      onSubmit: createSaver(received, null),
    });

    await fireEvent.changeText(getByLabelText("Store"), "Costco 2");
    await fireEvent.press(getByLabelText("Submit receipt"));

    await waitFor(() => expect(received.length).toBe(1));
    expect(received[0].store).toBe("Costco 2");
    expect(received[0].items[0].name).toBe("Milk");
  });
});
describe("User Story 4.1 Task 3: category picker", () => {
  it("US-4.1-T-3: shows the four categories with Miscellaneous selected for a new receipt", async () => {
    const { getByText, getByTestId } = await renderModal();

    expect(getByText("Category")).toBeTruthy();
    for (const label of ["Groceries", "Dining", "Transportation", "Miscellaneous"]) {
      expect(getByText(label)).toBeTruthy();
    }
    expect(getByTestId("category-miscellaneous").props.accessibilityState).toEqual({
      checked: true,
    });
    expect(getByTestId("category-dining").props.accessibilityState).toEqual({
      checked: false,
    });
  });

  it("US-4.1-T-3: sends the picked category with the receipt", async () => {
    const received: ReceiptDraft[] = [];
    const { getByLabelText, getByTestId } = await renderModal({
      onSubmit: createSaver(received, null),
    });

    await fireEvent.changeText(getByLabelText("Store"), "Chipotle");
    await fireEvent.changeText(getByLabelText("Item 1 name"), "Burrito");
    await fireEvent.changeText(getByLabelText("Item 1 price"), "1200");
    await fireEvent.press(getByTestId("category-dining"));
    expect(getByTestId("category-dining").props.accessibilityState).toEqual({
      checked: true,
    });
    await fireEvent.press(getByLabelText("Submit receipt"));

    await waitFor(() => expect(received.length).toBe(1));
    expect(received[0].category).toBe("dining");
  });

  it("US-4.1-T-3: an edited draft shows the category it was saved with", async () => {
    const { getByTestId } = await renderModal({
      initialDraft: { ...SAVED_DRAFT, category: "transportation" },
    });

    expect(
      getByTestId("category-transportation").props.accessibilityState
    ).toEqual({ checked: true });
    expect(
      getByTestId("category-miscellaneous").props.accessibilityState
    ).toEqual({ checked: false });
  });
});

describe("User Story 4.6 Task 1: cents-first price fields", () => {
  /** Render result, for the queries the helpers use. */
  type Rendered = Awaited<ReturnType<typeof render>>;

  /**
   * The amount a price field shows and announces (its accessibility value).
   * @param screen Render result
   * @param label Field's accessibility label
   * @returns Formatted amount such as "$12.50", or "$0.00" when empty
   */
  function amountOf(screen: Rendered, label: string): string {
    return (screen.getByLabelText(label).props.accessibilityValue as { text: string }).text;
  }

  /**
   * The overlay text drawn on top of a price field.
   * @param screen Render result
   * @param label Field's accessibility label
   * @returns The overlay Text element
   */
  function overlayOf(screen: Rendered, label: string): ReturnType<Rendered["getByTestId"]> {
    return screen.getByTestId(`${label} amount`, { includeHiddenElements: true });
  }

  /**
   * Types characters one at a time at the end of a field, like a number pad.
   * The hidden input holds raw digits, so each key is appended to them.
   * @param screen Render result
   * @param label Field's accessibility label
   * @param keys Characters to type
   * @returns The amount shown after each keystroke
   */
  async function typeKeys(screen: Rendered, label: string, keys: string): Promise<string[]> {
    const shown: string[] = [];
    for (const key of keys) {
      const value = screen.getByLabelText(label).props.value as string;
      await fireEvent.changeText(screen.getByLabelText(label), value + key);
      shown.push(amountOf(screen, label));
    }
    return shown;
  }

  /**
   * Presses backspace once at the end of a field.
   * @param screen Render result
   * @param label Field's accessibility label
   */
  async function backspace(screen: Rendered, label: string): Promise<void> {
    const value = screen.getByLabelText(label).props.value as string;
    await fireEvent.changeText(screen.getByLabelText(label), value.slice(0, -1));
  }

  it("US-4.6-T-1: item price, Tax, and Tip use a number pad, hold raw digits with hidden text and caret, and keep the cursor at the end", async () => {
    const screen = await renderModal({ initialDraft: SAVED_DRAFT });

    // Tax and Tip each have a visible label above the field, plus the summary row.
    expect(screen.getAllByText("Tax", { includeHiddenElements: true })).toHaveLength(2);
    expect(screen.getAllByText("Tip", { includeHiddenElements: true })).toHaveLength(2);

    expect(screen.getByLabelText("Item 1 price").props.value).toBe("500");
    expect(screen.getByLabelText("Tax").props.value).toBe("50");
    expect(screen.getByLabelText("Tip").props.value).toBe("");

    for (const label of ["Item 1 price", "Tax", "Tip"]) {
      const field = screen.getByLabelText(label);
      const value = field.props.value as string;
      expect(field.props.keyboardType).toBe("number-pad");
      expect(field.props.caretHidden).toBe(true);
      expect(field.props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ color: "transparent" })])
      );
      expect(field.props.selection).toEqual({ start: value.length, end: value.length });
    }
  });

  it("US-4.6-T-1: the overlay shows the formatted amount, or a $0.00 placeholder, and screen readers hear the amount", async () => {
    const screen = await renderModal({ initialDraft: SAVED_DRAFT });

    expect(overlayOf(screen, "Item 1 price").props.children).toBe("$5.00");
    expect(amountOf(screen, "Item 1 price")).toBe("$5.00");
    expect(overlayOf(screen, "Tax").props.children).toBe("$0.50");

    // Empty Tip: placeholder text in the placeholder color, announced as $0.00.
    const tip = overlayOf(screen, "Tip");
    expect(tip.props.children).toBe("$0.00");
    expect(tip.props.style).not.toEqual(overlayOf(screen, "Tax").props.style);
    expect(amountOf(screen, "Tip")).toBe("$0.00");

    // The overlay is hidden from screen readers, so the amount is read once.
    expect(tip.props.accessibilityElementsHidden).toBe(true);
    expect(tip.props.importantForAccessibility).toBe("no");
  });

  it("US-4.6-T-1: typing fills the price in from the cents and backspace removes the last digit", async () => {
    const screen = await renderModal();

    expect(screen.getByLabelText("Item 1 price").props.value).toBe("");
    expect(await typeKeys(screen, "Item 1 price", "1200")).toEqual([
      "$0.01",
      "$0.12",
      "$1.20",
      "$12.00",
    ]);
    expect(screen.getByLabelText("Item 1 price").props.value).toBe("1200");
    expect(overlayOf(screen, "Item 1 price").props.children).toBe("$12.00");

    await backspace(screen, "Item 1 price");
    expect(amountOf(screen, "Item 1 price")).toBe("$1.20");
    expect(screen.getByLabelText("Item 1 price").props.selection).toEqual({ start: 3, end: 3 });
  });

  it("US-4.6-T-1: a digit typed in the middle is added on the right, and a paste replaces the amount", async () => {
    const screen = await renderModal({ initialDraft: SAVED_DRAFT });

    // Input holds "500"; a 7 lands between the 5 and the zeros.
    await fireEvent.changeText(screen.getByLabelText("Item 1 price"), "5700");
    expect(amountOf(screen, "Item 1 price")).toBe("$50.07");

    // Pasting "$12.50" after the "50" in Tax replaces the amount.
    await fireEvent.changeText(screen.getByLabelText("Tax"), "50$12.50");
    expect(amountOf(screen, "Tax")).toBe("$12.50");

    // A paste with no digits is ignored.
    await fireEvent.changeText(screen.getByLabelText("Tax"), "1250abc");
    expect(amountOf(screen, "Tax")).toBe("$12.50");
  });

  it("US-4.6-T-1: input past $99,999.99 is ignored", async () => {
    const screen = await renderModal();

    await typeKeys(screen, "Item 1 price", "99999999");
    expect(amountOf(screen, "Item 1 price")).toBe("$99999.99");
    expect(screen.getByLabelText("Item 1 price").props.value).toBe("9999999");
  });

  it("US-4.6-T-1: submits the amounts shown, with tax and tip in the total", async () => {
    const received: ReceiptDraft[] = [];
    const screen = await renderModal({ onSubmit: createSaver(received, null) });

    await fireEvent.changeText(screen.getByLabelText("Store"), "Costco");
    await fireEvent.changeText(screen.getByLabelText("Item 1 name"), "Milk");
    await typeKeys(screen, "Item 1 price", "1250");
    await typeKeys(screen, "Tax", "116");
    await typeKeys(screen, "Tip", "200");
    expect(screen.getByTestId("receipt-total").props.children).toBe("$15.66");

    await fireEvent.press(screen.getByLabelText("Submit receipt"));

    await waitFor(() => expect(received.length).toBe(1));
    expect(received[0].items[0].price).toBe("12.50");
    expect(received[0].tax).toBe("1.16");
    expect(received[0].tip).toBe("2.00");
  });

  it("US-4.6-T-1: a saved draft shows its amounts and typing keeps filling in from the right", async () => {
    const received: ReceiptDraft[] = [];
    const screen = await renderModal({
      initialDraft: SAVED_DRAFT,
      onSubmit: createSaver(received, null),
    });

    expect(amountOf(screen, "Item 1 price")).toBe("$5.00");
    expect(await typeKeys(screen, "Item 1 price", "1")).toEqual(["$50.01"]);

    await fireEvent.press(screen.getByLabelText("Submit receipt"));

    await waitFor(() => expect(received.length).toBe(1));
    expect(received[0].items[0].price).toBe("50.01");
    expect(received[0].tax).toBe("0.50");
  });

  it("US-4.6-T-1: a scanned discount that is not a valid amount is shown as is", async () => {
    const screen = await renderModal({
      initialDraft: { ...SAVED_DRAFT, items: [{ id: "x", name: "Coupon", price: "-2.00" }] },
    });

    expect(overlayOf(screen, "Item 1 price").props.children).toBe("-2.00");
    expect(screen.getByLabelText("Item 1 price").props.value).toBe("200");
  });
});
