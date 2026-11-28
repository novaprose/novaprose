import { expect, test, type Page, type TestInfo } from '@playwright/test';

/**
 * Files (Nova Drive) in real browsers: the playground's drive plugin (?drive=1) on the drive server
 * Playwright starts in development mode. Every test works in a folder of its own, since the
 * browsers run side by side on one server.
 */

declare global {
  interface Window {
    editor: { ready: Promise<void>; setContent(html: string): void; getHTML(): string };
  }
}

// 1×1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function clickControl(page: Page, name: string) {
  const control = page.locator(`.nova-toolbar [data-control="${name}"]`).first();
  if (await control.isVisible()) return control.click();
  await page.locator('.nova-tb-more').click();
  await page.locator(`.nova-tb-overflow-popover [data-control="${name}"]`).click();
}

async function open(page: Page) {
  await page.goto('/?lang=en&drive=1');
  await page.waitForFunction(
    () =>
      typeof (window as { editor?: { setContent?: unknown } }).editor?.setContent === 'function',
  );
  await page.evaluate(async () => {
    await window.editor.ready;
    window.editor.setContent('<p>Text</p>');
  });
}

const folderName = (info: TestInfo) =>
  `e2e-${info.project.name}-${info.title.slice(0, 12).replace(/\W+/g, '-')}-${Date.now()}`;

/** The files window, in a new folder of the test's own. */
async function ownFolder(page: Page, folder: string) {
  await clickControl(page, 'drive');
  const files = page.getByRole('dialog', { name: 'Files' });
  await expect(files.getByRole('listbox')).toBeVisible();
  await files.getByRole('button', { name: 'New folder' }).click();
  await files.getByRole('textbox', { name: 'Folder name' }).fill(folder);
  await files.getByRole('button', { name: 'Create' }).click();
  // One click (one tap) opens a folder.
  await files.locator('.nova-drive-item', { hasText: folder }).click();
  await expect(files.locator('.nova-drive-crumbs')).toContainText(folder);
  return files;
}

const fileUrl = (folder: string, name: string) =>
  `http://localhost:1235/files/dev/${encodeURIComponent(folder)}/${name}`;

test('a picture: uploaded into a folder, shown, inserted into the text', async ({ page }, info) => {
  await open(page);
  const folder = folderName(info);
  const files = await ownFolder(page, folder);
  await files
    .locator('input[type="file"]')
    .setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  const item = files.locator('.nova-drive-item', { hasText: 'dot.png' });
  await expect(item).toHaveAttribute('aria-selected', 'true');
  await expect(files.getByRole('status')).toHaveText('Uploaded dot.png');
  // The thumbnail comes from the drive server.
  await expect
    .poll(() =>
      item.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBe(1);
  await files.getByRole('button', { name: 'Insert' }).click();
  await expect(files).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.editor.getHTML()))
    .toContain(`<img src="${fileUrl(folder, 'dot.png')}"`);
  await expect
    .poll(() =>
      page
        .locator('.nova-prosemirror img')
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
});

test('rename and delete: a new name, then a delete after asking', async ({ page }, info) => {
  await open(page);
  const files = await ownFolder(page, folderName(info));
  await files
    .locator('input[type="file"]')
    .setInputFiles({ name: 'old.png', mimeType: 'image/png', buffer: PNG });
  await expect(files.locator('.nova-drive-item', { hasText: 'old.png' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const actions = files.locator('.nova-drive-actions');
  await actions.getByRole('button', { name: 'Rename' }).click();
  const field = files.getByRole('textbox', { name: 'New name' });
  await field.fill('new.png');
  await field.press('Enter');
  await expect(files.locator('.nova-drive-item', { hasText: 'new.png' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await actions.getByRole('button', { name: 'Delete' }).click();
  await expect(actions).toContainText('Delete “new.png”?');
  await actions.getByRole('button', { name: 'Delete' }).click();
  await expect(files.getByRole('status')).toHaveText('Deleted new.png');
  await expect(files.locator('.nova-drive-note')).toHaveText(
    'This folder is empty. Drop files here or use Upload.',
  );
});

test('Browse in the image dialog: the files open over it, the choice fills the address', async ({
  page,
}, info) => {
  await open(page);
  const folder = folderName(info);
  const files = await ownFolder(page, folder);
  await files
    .locator('input[type="file"]')
    .setInputFiles({ name: 'pick.png', mimeType: 'image/png', buffer: PNG });
  await expect(files.getByRole('status')).toHaveText('Uploaded pick.png');
  await files.getByRole('listbox').press('Escape');
  await expect(files).toBeHidden();

  await page.locator('.nova-prosemirror p').click();
  await clickControl(page, 'image');
  const imageDialog = page.getByRole('dialog', { name: 'Insert image' });
  await imageDialog.getByRole('button', { name: 'Browse' }).click();
  const picker = page.getByRole('dialog', { name: 'Files' });
  await expect(picker.getByRole('listbox')).toBeVisible();
  await expect(imageDialog).toBeVisible();
  await picker.locator('.nova-drive-item', { hasText: folder }).click();
  await picker.locator('.nova-drive-item', { hasText: 'pick.png' }).click();
  await picker.getByRole('button', { name: 'Choose' }).click();
  await expect(picker).toBeHidden();
  await expect(imageDialog.getByRole('textbox', { name: 'Image URL' })).toHaveValue(
    fileUrl(folder, 'pick.png'),
  );
});
