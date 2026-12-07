# Faster token slip: short design

Date: 2026-12-05. Status: approved and built. The real-printer check is still to be done.

## Why

The customer pays, gets a slip with a token number, shows it at the counter and collects the order. The cashier
should do this with as few steps as possible, and the slip should be easy to read.

## Approaches

| Approach | Trade-off | Result |
| --- | --- | --- |
| A. Faster paper slip | No extra device. Serving staff read the paper. | **Chosen** |
| B. A plus a serving screen | Tracks "Served", but needs a second device, an extra staff step and more work. | Not now |

## Changes

### 1. Fewer steps

Today: pick items, enter cash, Charge, Print, confirm print window, New Bill.
After: pick items, Charge, (print window), Enter.

- The slip starts printing by itself once a bill is saved. It prints once.
- When printing finishes, **New Bill** is focused, so Enter starts the next customer.
- The **Print** button stays, for printing again. A second print is still marked REPRINT.
- If printing fails, the bill stays saved, an error is shown and Print is focused.
- If the saved bill differs from what was on screen (the existing warning), nothing prints by itself.
- Cash: an empty "Cash received" box means the **exact amount**. Type a number only when change is needed.
  A typed amount below the total is still rejected.
- UPI: the "Payment received" tick stays, so unpaid orders are not charged by mistake.

### 2. Shorter slip

Order from top to bottom:

1. Markers when they apply: TEST PRINT, CANCELLED, REPRINT
2. TOKEN and the large number
3. Items, one line each: `2 x Tea   ₹30.00`
4. Discount, round off (only when used), TOTAL, "Paid by Cash/UPI"
5. Shop name, address, phone, bill number, date and time, customer name (if given), header and footer text

- "Cash tendered" and "Change" are removed from the slip. The screen still shows the change.
- Subtotal is shown only when something changes the total (discount, GST or round off).
- When GST is on, the legal details stay: title, GSTIN, unit price per item, taxable value, CGST and SGST.
- Works on 58 mm and 80 mm paper. The preview and test print in Settings use the same layout.

### 3. Better-looking billing screen

- Larger product cards, showing how many of each item are in the cart.
- A clearer cart with the total standing out, and a large Charge button.
- One warm accent colour for selected items. Green stays for Charge.
- The computer's standard font instead of Arial.
- Always light theme. This avoids hard-to-read text on computers set to dark mode.
- Button names and keyboard shortcuts (`/`, Enter, Ctrl+Enter, Esc) stay the same.

## Not included

- The Dashboard, Bills, Products, Reports and Settings pages are not redesigned.
- No serving screen, held bills, split payment, offline mode or sizes and add-ons.
- The browser still shows its print window. Skipping it needs the optional shortcut in
  [runbook section 6](../../ops/runbook.md). No code can do that from a normal web page.
- No database changes. Bill and token numbering stay as they are.

## Also update

- Tests that expect "nothing prints by itself": `tests/e2e/billing.spec.ts`, `tests/e2e/full-flow.spec.ts`.
- Receipt tests: `tests/unit/receipt.test.ts`.
- `docs/ops/runbook.md` and `docs/ops/printer-test-checklist.md` where they say printing is always a manual click.
- This replaces the "manual printing only" decision in the 2026-11-10 design.

## Done when

- A cash sale with exact money takes: tap items, Charge, confirm print window, Enter.
- The slip prints once by itself with the layout above.
- Type check, lint, unit, integration and end-to-end tests pass.
- The slip is checked on the real printer (a person has to do this).

## Left to the builder

Exact colours, spacing and card layout. Restoring keyboard focus after the print window closes.
