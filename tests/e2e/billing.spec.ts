import { expect, test, type Page } from "@playwright/test";
import {
  cart,
  cashInput,
  chargeButton,
  chargeExact,
  countBills,
  newBill,
  openBillingAs,
  payable,
  printed,
  resetAndSeed,
  setProductPrice,
  setShopGst,
  successDialog,
  tile,
  type SeededShop,
} from "./helpers";

/** The print seam as seen from inside the page (see installPrintHook). */
type PrintWindow = {
  __printed: string[];
  __PRINT_HOOK__: (html: string) => void | Promise<void>;
  __finishPrint?: () => void;
};

/** A printer that takes its time: the print ends only when the test calls __finishPrint. */
async function holdPrint(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as PrintWindow;
    w.__PRINT_HOOK__ = (html) => {
      w.__printed.push(html);
      return new Promise<void>((resolve) => {
        w.__finishPrint = resolve;
      });
    };
  });
}

// Every group starts from a fresh database (tokens and bill numbers restart at
// 1), and the tests inside a group build on each other.
test.describe.configure({ mode: "serial" });

const PRICE_CHANGED_MESSAGE = "Prices or tax settings changed. Please review the new total and charge again.";

test.describe("cash charge, success screen and print", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("cashier bills 2 x Masala Tea + 1 x Samosa by cash; success shows token 1, bill number and total", async ({
    page,
  }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");

    await tile(page, "Masala Tea").click();
    await tile(page, "Masala Tea").click();
    await tile(page, "Samosa").click();
    await expect(cart(page).getByRole("listitem")).toHaveCount(2);
    await expect(cart(page).getByLabel("Quantity of Masala Tea")).toHaveValue("2");
    await expect(payable(page)).toHaveText("₹45.00");

    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await page.getByRole("button", { name: "Exact", exact: true }).click();
    await expect(cashInput(page)).toHaveValue("45");
    await chargeButton(page).click();

    const success = successDialog(page);
    await expect(success).toBeVisible();
    await expect(success.getByTestId("success-token")).toHaveText("1");
    await expect(success.getByTestId("success-bill-number")).toHaveText(/^B-\d{4}-000001$/);
    await expect(success.getByTestId("success-total")).toHaveText("₹45.00");
    // The slip prints by itself, once, and New Bill is ready for Enter.
    await expect.poll(async () => (await printed(page)).length).toBe(1);
    await expect(success.getByRole("button", { name: "New Bill" })).toBeFocused();
    await page.waitForTimeout(1000);
    expect(await printed(page)).toHaveLength(1);

    await page.keyboard.press("Enter");
    await expect(successDialog(page)).toBeHidden();
    await expect(cart(page).getByRole("listitem")).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Search products" })).toBeFocused();
    await expect(cashInput(page)).toHaveValue("");
    expect(await countBills(shop.shopId)).toBe(1);
  });

  test("the automatic slip is the original; printing again is marked REPRINT", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await chargeExact(page);
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("2");

    const [first] = await printed(page);
    expect(first).toContain("Samosa");
    expect(first).toMatch(/000002/);
    expect(first).not.toContain("REPRINT");

    const print = successDialog(page).getByRole("button", { name: "Print" });
    await expect(print).toBeEnabled();
    await print.click();
    await expect.poll(async () => (await printed(page)).length).toBe(2);
    expect((await printed(page))[1]).toContain("REPRINT");
  });

  test("Enter while the slip is still printing does nothing", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await holdPrint(page);
    await tile(page, "Samosa").click();
    await chargeButton(page).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);

    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    await expect(successDialog(page)).toBeVisible();
    expect(await printed(page)).toHaveLength(1);
    const next = successDialog(page).getByRole("button", { name: "New Bill" });
    await expect(next).not.toBeFocused();

    await page.evaluate(() => (window as unknown as PrintWindow).__finishPrint?.());
    await expect(next).toBeFocused();
  });

  test("a held Enter does not skip past the success screen", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await holdPrint(page);
    await tile(page, "Samosa").click();
    await chargeButton(page).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);

    // The key goes down while printing and stays down: later keydowns are auto-repeats.
    await page.keyboard.down("Enter");
    await page.evaluate(() => (window as unknown as PrintWindow).__finishPrint?.());
    const next = successDialog(page).getByRole("button", { name: "New Bill" });
    await expect(next).toBeFocused();
    await page.keyboard.down("Enter");
    await page.waitForTimeout(500);
    await expect(successDialog(page)).toBeVisible();

    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await expect(successDialog(page)).toBeHidden();
  });

  test("New Bill during printing still ends with the search box focused", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await holdPrint(page);
    await tile(page, "Samosa").click();
    await chargeButton(page).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);

    await newBill(page);
    const search = page.getByRole("searchbox", { name: "Search products" });
    await expect(search).toBeFocused();
    // The print window takes focus away, then closes.
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      (window as unknown as PrintWindow).__finishPrint?.();
    });
    await expect(search).toBeFocused();
  });

  test("a failed print keeps the bill and focuses Print", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await page.evaluate(() => {
      (window as unknown as PrintWindow).__PRINT_HOOK__ = () => {
        throw new Error("no paper");
      };
    });
    const before = await countBills(shop.shopId);
    await tile(page, "Samosa").click();
    await chargeButton(page).click();

    const success = successDialog(page);
    await expect(success.getByText("Printing failed. The bill is saved; press Print to try again.")).toBeVisible();
    await expect(success.getByRole("button", { name: "Print" })).toBeFocused();
    expect(await countBills(shop.shopId)).toBe(before + 1);
  });

  test("a replayed bill with a warning does not print by itself", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    const before = await countBills(shop.shopId);
    // The first charge reaches the server, but its answer never reaches the browser.
    let dropped = false;
    await page.route("**/billing", async (route) => {
      const request = route.request();
      if (!dropped && request.method() === "POST" && request.headers()["next-action"]) {
        dropped = true;
        await route.fetch();
        await route.abort();
        return;
      }
      await route.continue();
    });
    await tile(page, "Samosa").click();
    await chargeButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "Could not reach the server" })).toBeVisible();

    await page.getByRole("button", { name: "UPI", exact: true }).click();
    await page.getByLabel("Payment received").check();
    await chargeButton(page).click();

    const success = successDialog(page);
    await expect(success.getByRole("alert")).toContainText("already saved by an earlier attempt");
    await expect(success.getByRole("button", { name: "Print" })).toBeFocused();
    await page.waitForTimeout(1000);
    expect(await printed(page)).toEqual([]);
    expect(await countBills(shop.shopId)).toBe(before + 1);
  });
});

test.describe("double submit", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("double-clicking Charge (or two synchronous clicks) creates exactly one bill", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Masala Tea").click();
    await page.getByRole("button", { name: "Exact", exact: true }).click();
    await chargeButton(page).dblclick();
    await expect(successDialog(page)).toBeVisible();
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("1");
    await page.waitForTimeout(500);
    expect(await countBills(shop.shopId)).toBe(1);

    await newBill(page);
    await tile(page, "Samosa").click();
    await page.getByRole("button", { name: "Exact", exact: true }).click();
    // Charge requests from here on (the automatic print is a Server Action too, so match the bill payload).
    let actionPosts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.headers()["next-action"] && r.postData()?.includes("idempotencyKey")) actionPosts++;
    });
    // Two clicks in the same task, before React can re-render the disabled state.
    await chargeButton(page).evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(successDialog(page)).toBeVisible();
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("2");
    await page.waitForTimeout(500);
    expect(await countBills(shop.shopId)).toBe(2);
    // The in-flight guard sent one request, not two (idempotency is the second line of defence).
    expect(actionPosts).toBe(1);
  });
});

test.describe("payment validation", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("UPI cannot be charged until Payment received is ticked", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await page.getByRole("button", { name: "UPI", exact: true }).click();
    await expect(chargeButton(page)).toBeDisabled();
    await page.getByLabel("UPI reference (optional)").fill("UTR12345");
    await expect(chargeButton(page)).toBeDisabled();
    await page.keyboard.press("Control+Enter");
    await page.waitForTimeout(500);
    expect(await countBills(shop.shopId)).toBe(0);

    await page.getByLabel("Payment received").check();
    await expect(chargeButton(page)).toBeEnabled();
    await chargeButton(page).click();
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("1");
    await expect(successDialog(page).getByTestId("success-total")).toHaveText("₹15.00");
  });

  test("an invalid cash amount like 12.5.5 shows an inline error and blocks Charge", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await cashInput(page).fill("12.5.5");
    await expect(page.getByRole("alert").filter({ hasText: "valid amount" })).toBeVisible();
    await expect(chargeButton(page)).toBeDisabled();

    await cashInput(page).fill("10");
    await expect(page.getByText("less than the payable amount")).toBeVisible();
    await expect(chargeButton(page)).toBeDisabled();

    await page.getByRole("button", { name: "₹50", exact: true }).click();
    await expect(cashInput(page)).toHaveValue("50");
    await expect(page.getByTestId("change-due")).toHaveText("₹35.00");
    await expect(chargeButton(page)).toBeEnabled();
    expect(await countBills(shop.shopId)).toBe(1);
  });

  test("an invalid customer phone is shown under the field and nothing is charged", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await page.getByRole("button", { name: "Add customer details" }).click();
    await page.getByLabel("Customer name").fill("Ravi");
    await page.getByLabel("Customer phone").fill("12345");
    await page.getByRole("button", { name: "Exact", exact: true }).click();
    await chargeButton(page).click();
    await expect(page.locator("#customer-phone-error")).toHaveText("Enter a valid phone number");
    await expect(successDialog(page)).toBeHidden();
    expect(await countBills(shop.shopId)).toBe(1);

    await page.getByLabel("Customer phone").fill("");
    await expect(page.locator("#customer-phone-error")).toHaveCount(0);
    await chargeButton(page).click();
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("2");
  });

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
});

test.describe("prices and settings changed behind the cashier", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("a changed product price refreshes the cart and charges nothing", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Masala Tea").click();
    await expect(payable(page)).toHaveText("₹15.00");
    await page.getByRole("button", { name: "Exact", exact: true }).click();

    await setProductPrice(shop.products.masalaTea, 2000);
    await chargeButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: PRICE_CHANGED_MESSAGE })).toBeVisible();
    await expect(successDialog(page)).toBeHidden();
    await expect(payable(page)).toHaveText("₹20.00");
    await expect(cart(page).getByRole("listitem").filter({ hasText: "Masala Tea" })).toContainText("₹20.00");
    expect(await countBills(shop.shopId)).toBe(0);
    // The ₹15 tendered no longer covers the bill.
    await expect(chargeButton(page)).toBeDisabled();

    await chargeExact(page);
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("1");
    await expect(successDialog(page).getByTestId("success-total")).toHaveText("₹20.00");
  });

  test("a GST change recalculates the payable from fresh settings; charging again succeeds", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await tile(page, "Samosa").click();
    await tile(page, "Samosa").click();
    await expect(payable(page)).toHaveText("₹45.00");
    await page.getByRole("button", { name: "Exact", exact: true }).click();

    await setShopGst(shop.shopId, { enabled: true, rateBp: 500, inclusive: false });
    await chargeButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: PRICE_CHANGED_MESSAGE })).toBeVisible();
    await expect(successDialog(page)).toBeHidden();
    // 45.00 + 5% exclusive GST (2.25).
    await expect(payable(page)).toHaveText("₹47.25");
    expect(await countBills(shop.shopId)).toBe(1);

    await chargeExact(page);
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("2");
    await expect(successDialog(page).getByTestId("success-total")).toHaveText("₹47.25");
    expect(await countBills(shop.shopId)).toBe(2);
  });
});

test.describe("keyboard shortcuts", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("/ focuses search, Enter adds the top result, Ctrl+Enter charges", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    const search = page.getByRole("searchbox", { name: "Search products" });
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("/");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");

    await page.keyboard.type("samo");
    await expect(tile(page, "Masala Tea")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("");
    await expect(cart(page).getByRole("listitem").filter({ hasText: "Samosa" })).toBeVisible();

    // No cash typed: that means the exact amount, so Ctrl+Enter charges at once.
    await page.keyboard.press("Control+Enter");
    await expect(successDialog(page).getByTestId("success-token")).toHaveText("1");
    expect(await countBills(shop.shopId)).toBe(1);
    await newBill(page);
  });

  test("Esc asks for confirmation before clearing a non-empty cart", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Masala Tea").click();
    await tile(page, "Samosa").click();
    await expect(cart(page).getByRole("listitem")).toHaveCount(2);

    await page.keyboard.press("Escape");
    const confirm = page.getByRole("alertdialog", { name: "Clear the cart?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Keep items" }).click();
    await expect(confirm).toBeHidden();
    await expect(cart(page).getByRole("listitem")).toHaveCount(2);

    await page.keyboard.press("Escape");
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Clear cart" }).click();
    await expect(cart(page).getByRole("listitem")).toHaveCount(0);
    await expect(payable(page)).toHaveText("₹0.00");
  });
});

test.describe("discounts", () => {
  let shop: SeededShop;
  test.beforeAll(async () => {
    shop = await resetAndSeed();
  });

  test("a cashier with the default limits (0) cannot discount", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Masala Tea").click();
    await expect(page.getByText("Discounts are not allowed for cashiers")).toBeVisible();
    await expect(page.getByLabel("Discount amount")).toHaveCount(0);
  });

  test("an owner applies a flat and a percent discount", async ({ page }) => {
    await openBillingAs(page, shop.owner, "OWNER");
    await tile(page, "Masala Tea").click();
    await tile(page, "Masala Tea").click();
    await expect(payable(page)).toHaveText("₹30.00");

    await page.getByLabel("Discount amount").fill("5");
    await expect(payable(page)).toHaveText("₹25.00");

    await page.getByRole("button", { name: "Percent discount" }).click();
    await page.getByLabel("Discount amount").fill("10");
    await expect(payable(page)).toHaveText("₹27.00");

    await page.getByLabel("Discount amount").fill("");
    await expect(payable(page)).toHaveText("₹30.00");

    await page.getByLabel("Discount amount").fill("10");
    await chargeExact(page);
    await expect(successDialog(page).getByTestId("success-total")).toHaveText("₹27.00");
    expect(await countBills(shop.shopId)).toBe(1);
  });

  test("a product card shows how many are in the cart", async ({ page }) => {
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await tile(page, "Samosa").click();
    await expect(tile(page, "Samosa")).toHaveAccessibleName("Add Samosa, ₹15.00, 2 in cart");
    await expect(tile(page, "Masala Tea")).toHaveAccessibleName("Add Masala Tea, ₹15.00");
  });

  test("Charge stays in view when the cart column has to scroll", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 380 });
    await openBillingAs(page, shop.cashier, "CASHIER");
    await tile(page, "Samosa").click();
    await tile(page, "Masala Tea").click();
    await expect(chargeButton(page)).toBeInViewport({ ratio: 1 });
  });
});
