import { expect, test, type Page } from "@playwright/test";

// The grid is drawn on a canvas, so cells are addressed by pixel position.
// Mirrors HEADER_WIDTH / HEADER_HEIGHT in src/lib/GridRenderer.ts.
const HEADER_WIDTH = 44;
const HEADER_HEIGHT = 24;

async function clickCell(page: Page, x: number, y: number) {
  const canvas = page.locator("canvas.ss-canvas");
  await canvas.click({ position: { x: HEADER_WIDTH + x, y: HEADER_HEIGHT + y } });
}

const editor = (page: Page) => page.locator("textarea");
const log = (page: Page) => page.getByText(/^change @/);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas.ss-canvas")).toBeVisible();
});

test("typing then Enter commits a value", async ({ page }) => {
  await clickCell(page, 20, 10);
  await page.keyboard.type("hello");
  await page.keyboard.press("Enter");
  await expect(log(page).first()).toContainText('@(0,0) [edit] null -> "hello"');
});

test("IME composition is not committed until it ends", async ({ page }) => {
  await clickCell(page, 20, 10);
  const ta = editor(page);
  await ta.focus();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
  await expect(log(page)).toHaveCount(0);
  // Enter while composing must not commit (composition freeze invariant).
  await page.keyboard.press("Enter");
  await expect(log(page)).toHaveCount(0);
  await cdp.send("Input.insertText", { text: "日本" });
  await page.keyboard.press("Enter");
  await expect(log(page).first()).toContainText("日本");
});

test("an Enter the IME consumed (keyCode 229, composition already ended) does not commit", async ({
  page,
}) => {
  await clickCell(page, 20, 10);
  await page.keyboard.type("abc");
  const cdp = await page.context().newCDPSession(page);
  const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 229 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...enter });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
  await expect(log(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(log(page).first()).toContainText('"abc"');
});

test("paste writes multiple cells from tab-separated text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await clickCell(page, 20, 10);
  await page.evaluate(() => navigator.clipboard.writeText("a\tb\nc\td"));
  await page.keyboard.press("ControlOrMeta+v");
  await expect(log(page).first()).toBeVisible();
  await expect(log(page)).toHaveCount(4);
  for (const [row, col, value] of [
    [0, 0, "a"],
    [0, 1, "b"],
    [1, 0, "c"],
    [1, 1, "d"],
  ] as const) {
    await expect(page.getByText(`@(${row},${col}) [paste] null -> "${value}"`)).toBeVisible();
  }
});

test("undo reverts a committed edit", async ({ page }) => {
  await clickCell(page, 20, 10);
  await page.keyboard.type("x");
  await page.keyboard.press("Enter");
  await expect(log(page)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(log(page).first()).toContainText('"x" -> null');
});
