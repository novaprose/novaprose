import { expect, test, type Page } from '@playwright/test';

/** Tables in real browsers: sorting, table and cell properties, a narrow screen. */

const html = (page: Page) =>
  page.evaluate(() => (window as unknown as { editor: { getHTML(): string } }).editor.getHTML());

async function open(page: Page, content: string) {
  await page.goto('/?lang=en');
  await page.evaluate(async (value) => {
    const editor = (
      window as unknown as {
        editor: { ready: Promise<void>; setContent(h: string, o: object): void };
      }
    ).editor;
    await editor.ready;
    editor.setContent(value, { addToHistory: false });
  }, content);
}

/** A button of the table context toolbar. */
const contextButton = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Table options' }).locator(`[data-control="${name}"]`);

const TABLE =
  '<table><tbody><tr><th><p>Item</p></th><th><p>Cost</p></th></tr><tr><td><p>Hosting</p></td><td><p>$1,200</p></td></tr><tr><td><p>Domains</p></td><td><p>$45</p></td></tr></tbody></table>';

test('sorting by a column through the menu', async ({ page }) => {
  await open(page, TABLE);
  await page.locator('.nova-prosemirror').getByText('$45', { exact: true }).click();
  await contextButton(page, 'advtablesort').click();
  await page.locator('.nova-popover-menu [role^="menuitem"]', { hasText: 'A → Z' }).click();
  const costs = await page.locator('.nova-prosemirror td:nth-child(2)').allTextContents();
  expect(costs).toEqual(['$45', '$1,200']);
});

test('table properties: 100% wide and centered', async ({ page }) => {
  await open(page, TABLE);
  await page.locator('.nova-prosemirror').getByText('Domains', { exact: true }).click();
  await contextButton(page, 'tableprops').click();
  const dialog = page.getByRole('dialog', { name: 'Table properties' });
  await dialog.getByLabel('Width').fill('100%');
  await dialog.getByLabel('Alignment on the page').selectOption('center');
  await dialog.getByRole('button', { name: 'Save' }).click();
  expect(await html(page)).toContain(
    '<table style="width: 100%; margin-left: auto; margin-right: auto;">',
  );
});

test('cell properties: header and vertical alignment', async ({ page }) => {
  await open(page, TABLE);
  await page.locator('.nova-prosemirror').getByText('Hosting', { exact: true }).click();
  await contextButton(page, 'tablecellprops').click();
  const dialog = page.getByRole('dialog', { name: 'Cell properties' });
  await dialog.getByLabel('Vertical alignment').selectOption('middle');
  await dialog.getByLabel('Cell type').selectOption('th');
  await dialog.getByRole('button', { name: 'Save' }).click();
  expect(await html(page)).toContain('<th style="vertical-align: middle;"><p>Hosting</p></th>');
});

test('a narrow screen: a wide table scrolls inside the editor, the page does not', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const wide = `<table><tbody><tr>${Array.from({ length: 8 }, (_, i) => `<td><p>Column number ${i + 1}</p></td>`).join('')}</tr></tbody></table>`;
  await open(page, wide);
  const pageScrolls = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(pageScrolls).toBe(false);
  const wrapperScrolls = await page
    .locator('.nova-prosemirror .tableWrapper')
    .evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(wrapperScrolls).toBe(true);
});

test('a touch screen: "Select cells", then a tap selects a block of cells to merge', async ({
  page,
  isMobile,
}) => {
  await open(page, TABLE);
  const cell = (text: string) => page.locator('.nova-prosemirror').getByText(text, { exact: true });
  const select = contextButton(page, 'tableselectcells');
  if (!isMobile) {
    // A mouse has Shift+click and dragging: the table toolbar doesn't offer the button.
    await cell('Hosting').click();
    await expect(contextButton(page, 'advtablesort')).toBeVisible();
    await expect(select).toHaveCount(0);
    return;
  }
  await cell('Hosting').tap();
  await select.tap();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const selected = page.locator('.nova-prosemirror .selectedCell');
  await expect(selected).toHaveCount(1);
  await cell('$45').tap();
  await expect(selected).toHaveCount(4);
  await contextButton(page, 'tablemergecells').tap();
  await expect.poll(() => html(page)).toContain('<td colspan="2" rowspan="2">');
  // Merging changed the document: the mode is over.
  await expect(select).toHaveAttribute('aria-pressed', 'false');
});
