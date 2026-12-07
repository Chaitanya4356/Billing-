# Faster Token Slip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cashier picks items, presses Charge, the token slip prints by itself, and Enter starts the next customer.

**Architecture:** No server or database changes. The slip layout changes in the receipt HTML renderer. The empty-cash rule is one pure function used by the billing screen. Auto-print lives in the success screen and reuses the existing `printBillAction` and `printReceiptHtml`.

**Tech Stack:** Next.js 16.4.6 (App Router), React 19.3.0, TypeScript strict, Tailwind 4.3.3, Vitest 5.1.0, Playwright 1.65.0.

**Spec:** `docs/superpowers/specs/2026-12-05-faster-slip-design.md`

## Global Constraints

- Work on the current branch `dev`. Run the commit steps only if the user said yes to commits; otherwise skip them. Never push. End commit messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- `AGENTS.md`: this Next.js version differs from older ones. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code.
- No database, schema, numbering or server-service changes. No new dependencies.
- Keep accessible names: "Charge …", "Exact", "Cash received (₹)", "Print", "New Bill", the dialog title "Bill saved", and product buttons starting `Add <name>`. Keep all `data-testid` values and the `/`, Enter, Ctrl+Enter, Esc shortcuts.
- Slip: 58 mm and 80 mm, monospace, no background colours, no external resources. Every dynamic string goes through `escapeHtml`.
- Only the billing screen, success screen, slip and global theme change.
- `npm run test:e2e` starts its own server on port 3000 against the test database. A dev server already on 3000 must be stopped first: ask the user, do not kill it silently.
- Baseline on 2026-12-05: `npm run typecheck` passes, `npm run test:unit` passes 308 tests. Database container `billing-db` was healthy. Run `npm run test:int` and `npm run test:e2e` once before Task 1 and record any failure that already exists.

## Review Focus

1. One bill, one automatic slip: React dev double-effects must not print twice (Task 3).
2. `0` or junk in the cash box must never count as "exact amount" (Task 2).
3. Extra Enter presses while the slip is still printing must not close the screen or print again (Task 3).
4. Print failure: bill stays saved once, error shown, Print focused (Task 3).
5. A bill replayed after a lost response, with a warning, must not print by itself (Task 3).

## Files

| File | Change |
| --- | --- |
| `src/modules/printing/render-html.ts` | New slip order and item lines |
| `src/modules/billing/screen.ts` | Add `effectiveCashPaise` |
| `src/app/(app)/billing/BillingClient.tsx` | Use it; pass `autoPrint` and quantities |
| `src/app/(app)/billing/PaymentPanel.tsx` | Placeholder, styling |
| `src/app/(app)/billing/SuccessScreen.tsx` | Auto-print and focus |
| `src/app/(app)/billing/ProductGrid.tsx`, `CartPanel.tsx`, `src/app/globals.css` | Look |
| `tests/unit/receipt.test.ts`, `tests/unit/billing-screen.test.ts`, `tests/e2e/*` | Tests |
| `docs/ops/runbook.md`, `docs/ops/printer-test-checklist.md`, 2026-11-10 spec | Docs |

---

### Task 1: Shorter slip

**Files:**
- Modify: `src/modules/printing/render-html.ts`
- Test: `tests/unit/receipt.test.ts`

**Interfaces:**
- Produces: `renderReceiptHtml(data: ReceiptData, paperWidth: 58 | 80): string`, signature unchanged. `ReceiptData` and `buildReceiptData` unchanged (`cashTenderedPaise` and `changePaise` stay in the model, they are just not printed). `<div class="token">N</div>` stays exactly in that form.

Order of output: markers, `TOKEN` and number, rule, items, rule, subtotal block, `TOTAL`, `Paid by`, rule, header, shop name, address, phone, GSTIN, title, `Bill: …`, date and time, `Customer: …`, footer.

- GST off: one line per item, `<div class="row item"><span class="item-name">2 x Masala Chai</span><span class="amt">₹30.00</span></div>`. Long names wrap; the amount does not.
- GST on: keep the current two-line item (name, then `2 x ₹15.00` and amount).
- `Subtotal` only when `discountPaise > 0`, `roundOffPaise !== 0` or `gst !== null`.
- No `Tendered`, no `Change`.

- [ ] **Step 1: Write the failing tests.** Replace the tests "shows qty x price and line total for each item" and "shows tendered and change for cash, neither for UPI" with:

```ts
it("prints one line per item without unit price when GST is off", () => {
  const html = renderReceiptHtml(receipt(), 58);
  expect(html).toContain('<span class="item-name">2 x Masala Chai</span><span class="amt">₹30.00</span>');
  expect(html).not.toContain("₹15.00");
});

it("keeps the unit price per item when GST is on", () => {
  const gst = { inclusive: true, rateBp: 500, taxablePaise: 4762, cgstPaise: 119, sgstPaise: 119 };
  expect(renderReceiptHtml(receipt({ gst }), 58)).toContain("2 x ₹15.00");
});

it("shows how it was paid but never tendered or change", () => {
  const cash = renderReceiptHtml(receipt(), 58);
  expect(cash).toContain("Cash");
  expect(cash).not.toMatch(/Tendered|Change/);
  const upi = renderReceiptHtml(receipt({ paymentMethod: "UPI", cashTenderedPaise: null, changePaise: null }), 58);
  expect(upi).toContain("UPI");
});

it("shows the subtotal only when something changes the total", () => {
  expect(renderReceiptHtml(receipt(), 58)).not.toContain("Subtotal");
  expect(renderReceiptHtml(receipt({ discountPaise: 500 }), 58)).toContain("Subtotal");
  expect(renderReceiptHtml(receipt({ roundOffPaise: -20 }), 58)).toContain("Subtotal");
  const gst = { inclusive: true, rateBp: 500, taxablePaise: 4762, cgstPaise: 119, sgstPaise: 119 };
  expect(renderReceiptHtml(receipt({ gst }), 58)).toContain("Subtotal");
});

it("puts items and total before the shop details", () => {
  const html = renderReceiptHtml(receipt(), 58);
  const at = (s: string) => html.indexOf(s);
  expect(at('class="token"')).toBeLessThan(at("Masala Chai"));
  expect(at("Masala Chai")).toBeLessThan(at("TOTAL"));
  expect(at("TOTAL")).toBeLessThan(at("Chai Point"));
  expect(at("Chai Point")).toBeLessThan(at("INV-2627-000042"));
  expect(at("INV-2627-000042")).toBeLessThan(at("Thank you"));
});
```

- [ ] **Step 2:** Run `npx vitest run --project unit tests/unit/receipt.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Change `renderReceiptHtml` and its `css()` to the layout above.
- [ ] **Step 4:** Run `npm run test:unit`. Expected: all pass, including `sample.test.ts`.
- [ ] **Step 5: Commit** `feat(printing): shorter token-first slip`

---

### Task 2: Empty cash box means exact amount

**Files:**
- Modify: `src/modules/billing/screen.ts`, `src/app/(app)/billing/BillingClient.tsx`, `src/app/(app)/billing/PaymentPanel.tsx`
- Test: `tests/unit/billing-screen.test.ts`, `tests/e2e/billing.spec.ts`

**Interfaces:**
- Produces: `effectiveCashPaise(typedPaise: number | null, totalPaise: number | null): number | null` in `screen.ts`; returns `typedPaise ?? totalPaise`.

`parseCashText` is unchanged. Unparseable text still blocks Charge and must not fall back to the total. "Change due" shows only when an amount was typed. The cash input gets `placeholder="Exact amount"`. The Exact button stays.

- [ ] **Step 1: Write the failing unit test**

```ts
describe("effectiveCashPaise", () => {
  it("uses the total when nothing was typed", () => {
    expect(effectiveCashPaise(null, 4500)).toBe(4500);
  });
  it("keeps a typed amount, including zero", () => {
    expect(effectiveCashPaise(5000, 4500)).toBe(5000);
    expect(effectiveCashPaise(0, 4500)).toBe(0);
  });
  it("is unknown while there is no total", () => {
    expect(effectiveCashPaise(null, null)).toBeNull();
  });
});
```

- [ ] **Step 2:** Run `npx vitest run --project unit tests/unit/billing-screen.test.ts`. Expected: FAIL, `effectiveCashPaise` not exported.
- [ ] **Step 3:** Add the function and use it in `BillingClient` for readiness and the `cashTenderedPaise` sent by `charge()`, only when `cashParse.ok`.
- [ ] **Step 4:** Update e2e. In "/ focuses search, Enter adds the top result, Ctrl+Enter charges", delete the "Ctrl+Enter is ignored … no cash entered" block and the `Exact` click, so Ctrl+Enter charges straight after adding Samosa. Add to "payment validation":

```ts
test("an empty cash box charges the exact amount; a typed 0 does not", async ({ page }) => {
  await openBillingAs(page, shop.cashier, "CASHIER");
  await tile(page, "Samosa").click();
  await cashInput(page).fill("0");
  await expect(chargeButton(page)).toBeDisabled();
  await cashInput(page).fill("");
  await expect(page.getByTestId("change-due")).toHaveCount(0);
  await chargeButton(page).click();
  await expect(successDialog(page).getByTestId("success-total")).toHaveText("₹15.00");
  await expect(successDialog(page)).toContainText("₹0.00"); // change due
});
```

This test creates a bill in a shared group: adjust any later bill-count or token assertion in that group to match.

- [ ] **Step 5:** Run `npm run test:unit`, `npm run typecheck`, `npm run test:e2e -- tests/e2e/billing.spec.ts`. Expected: pass.
- [ ] **Step 6: Commit** `feat(billing): empty cash box means exact amount`

---

### Task 3: Print by itself, then Enter for the next customer

**Files:**
- Modify: `src/app/(app)/billing/SuccessScreen.tsx`, `src/app/(app)/billing/BillingClient.tsx`
- Test: `tests/e2e/helpers.ts`, `billing.spec.ts`, `full-flow.spec.ts`, `bills.spec.ts`, `audit.spec.ts`

**Interfaces:**
- Produces: `SuccessScreen({ bill, warning, autoPrint, onNewBill })` with `autoPrint: boolean`. `BillingClient` passes `autoPrint={success.warning === null}`.

Behaviour:
- With `autoPrint`, print once on open, using the same function as the Print button. A ref guards against the effect running twice.
- While that first print is running, focus is on the dialog itself (`tabIndex={-1}`), not on a button. New Bill stays clickable.
- Print succeeded: focus New Bill. Do this after the print call returns, because the hidden print frame takes focus.
- Print failed: show the existing error message and focus Print.
- Without `autoPrint`: focus Print, as today.
- Update the component's doc comment: it no longer says nothing prints by itself.

- [ ] **Step 1: Change the helpers.** `chargeExact` and `chargeUpiBill` record `printed(page).length` before charging and wait until it is one higher. Remove the `print` option from `chargeCashBill` (and `{ print: true }` in `bills.spec.ts`): every bill is now printed once.
- [ ] **Step 2: Write the failing e2e tests** in `billing.spec.ts`. Replace the "Nothing printed on its own", "No auto-print" parts with these assertions:

```ts
// cash success test
await expect.poll(async () => (await printed(page)).length).toBe(1);
await expect(success.getByRole("button", { name: "New Bill" })).toBeFocused();
await page.waitForTimeout(1000);
expect(await printed(page)).toHaveLength(1); // exactly one automatic slip
await page.keyboard.press("Enter");
await expect(successDialog(page)).toBeHidden();
await expect(page.getByRole("searchbox", { name: "Search products" })).toBeFocused();
```

"the second is marked REPRINT": the first entry (automatic) has no `REPRINT`; one click on Print adds a second entry that has it.

Add three tests:
- `"Enter while the slip is still printing does nothing"`: set `window.__PRINT_HOOK__` to push the HTML and return a promise the test resolves later. Charge, press Enter twice: dialog still visible, one entry, New Bill not focused. Resolve: New Bill focused.
- `"a failed print keeps the bill and focuses Print"`: hook throws. Expect text `Printing failed. The bill is saved; press Print to try again.`, Print focused, `countBills` up by exactly 1.
- `"a replayed bill with a warning does not print by itself"`: with `page.route`, for the first Server Action POST (header `next-action`) call `route.fetch()` then `route.abort()`. After the network error, switch to UPI, tick "Payment received", Charge. Expect the "already saved by an earlier attempt" alert, Print focused, `printed(page)` empty after 1 s, one bill.

- [ ] **Step 3:** Run `npm run test:e2e -- tests/e2e/billing.spec.ts`. Expected: new tests FAIL.
- [ ] **Step 4:** Implement the behaviour above.
- [ ] **Step 5: Fix the other expectations.** In `full-flow.spec.ts` remove the two manual Print clicks on the success screen (each bill already printed once), and `count("Bill printed")` becomes `3` (bill 3 now prints too). `bills.spec.ts` and `audit.spec.ts` bills now have print count 1 and an extra "Bill printed" audit row: update only assertions that this changes.
- [ ] **Step 6:** Run `npm run test:e2e`. Expected: all pass.
- [ ] **Step 7: Commit** `feat(billing): print the slip automatically after charge`

---

### Task 4: Better-looking billing screen

**Files:**
- Modify: `src/app/(app)/billing/ProductGrid.tsx`, `CartPanel.tsx`, `PaymentPanel.tsx`, `BillingClient.tsx`, `src/app/globals.css`
- Test: `tests/e2e/billing.spec.ts`

**Interfaces:**
- Produces: `ProductGrid` prop `quantities: ReadonlyMap<string, number>` (product id to cart quantity), built in `BillingClient` from `cart.lines`.

Requirements:
- `globals.css`: remove the `prefers-color-scheme: dark` block, set `color-scheme: light`, font `system-ui, "Segoe UI", sans-serif`.
- Product cards: larger; when in the cart show a count badge and an amber border (`amber-600`, background `amber-50`). Accessible name `Add <name>, <price>`, plus `, <n> in cart` when n > 0.
- Selected category, payment method and discount type use the same amber accent with dark text.
- Cart: clearer rows; the payable amount stands out. Charge stays green and full width.
- Touch targets stay at least 44 px (`min-h-11`).

- [ ] **Step 1: Write the failing test** in `billing.spec.ts`:

```ts
test("a product card shows how many are in the cart", async ({ page }) => {
  await openBillingAs(page, shop.cashier, "CASHIER");
  await tile(page, "Samosa").click();
  await tile(page, "Samosa").click();
  await expect(tile(page, "Samosa")).toHaveAccessibleName("Add Samosa, ₹15.00, 2 in cart");
  await expect(tile(page, "Masala Tea")).toHaveAccessibleName("Add Masala Tea, ₹15.00");
});
```

- [ ] **Step 2:** Run it with `npm run test:e2e -- tests/e2e/billing.spec.ts -g "in the cart"`. Expected: FAIL on the name.
- [ ] **Step 3:** Implement the requirements.
- [ ] **Step 4:** Run `npm run test:e2e`, `npm run lint`, `npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Look at the billing screen in a browser at 1280×800, 800×600 and 375×812: no overlap, no sideways scroll, Charge reachable. Also check login, dashboard and bills still read well with the new font and theme.
- [ ] **Step 6: Commit** `feat(billing): clearer billing screen`

---

### Task 5: Docs and final check

**Files:**
- Modify: `docs/ops/runbook.md`, `docs/ops/printer-test-checklist.md`, `docs/superpowers/specs/2026-11-10-billing-token-system-design.md`, `docs/superpowers/specs/2026-12-05-faster-slip-design.md`

- [ ] **Step 1:** Runbook daily use: the slip prints by itself after Charge, Enter starts the next bill, Print prints again (marked REPRINT), empty cash box means exact. Runbook section 6 step 4: the shortcut removes the print window; with it, no click is needed.
- [ ] **Step 2:** Checklist section 4: the receipt prints once by itself; remove "Nothing printed before you pressed Print". Section 6: "Charge a test bill: it prints at once." Update "Known limitations" so the dialog appears after Charge too.
- [ ] **Step 3:** In the 2026-11-10 spec add a line under section 9 and the Printing decision: manual-only printing was replaced by the 2026-12-05 design. Set the new spec's status to "approved and built".
- [ ] **Step 4:** Run `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:int`, `npm run test:e2e`, `npm run build`. Expected: all pass.
- [ ] **Step 5:** Tell the user that the real-printer check in `printer-test-checklist.md` is still theirs to do.
- [ ] **Step 6: Commit** `docs: automatic slip printing`
