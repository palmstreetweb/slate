import { test, expect } from '@playwright/test';

const MATRIX_AND_SCALE_FORM = {
  id: 'f_e2e_hover_check',
  name: 'Hover Contrast Check',
  slug: '99112233',
  createdAt: '2026-12-18T00:00:00Z',
  updatedAt: '2026-12-18T00:00:00Z',
  status: 'draft',
  schema: {
    brand: { name: 'Hover Contrast Check' },
    theme: 'sunset',
    themeMode: 'light',
    questions: [
      {
        id: 'q_matrix',
        type: 'matrix',
        title: 'Choose for both',
        rows: [
          { label: 'Row A', value: 'row_a' },
          { label: 'Row B', value: 'row_b' },
        ],
        columns: [
          { label: 'Adult', value: 'adult' },
          { label: 'Juvenile', value: 'juvenile' },
        ],
        multiple: true,
        required: false,
      },
      {
        id: 'q_scale',
        type: 'scale',
        title: 'Rate this',
        min: 1,
        max: 5,
        required: true,
      },
      {
        id: 'q_end',
        type: 'short_text',
        title: 'Notes',
      },
      { id: 'thanks', type: 'thanks', title: 'Done' },
    ],
  },
};

test.describe('Matrix & Scale selected hover contrast (real Chromium)', () => {
  test('hovering a selected Matrix or Scale cell keeps its selected accent fill', async ({
    page,
  }) => {
    await page.addInitScript((form) => {
      window.localStorage.setItem('slate-forms', JSON.stringify([form]));
    }, MATRIX_AND_SCALE_FORM);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/forms/${MATRIX_AND_SCALE_FORM.id}/preview`);

    // 1. Matrix cell: select first cell, let 120ms transition settle, then hover over it
    const matrixCell = page.locator('.slate-matrix-cell').first();
    await expect(matrixCell).toBeVisible();
    await matrixCell.click();
    await expect(matrixCell).toHaveClass(/slate-matrix-cell--selected/);

    await page.mouse.move(10, 10);
    await page.waitForTimeout(200);
    const matrixSelectedBg = await matrixCell.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    await matrixCell.hover();
    await page.waitForTimeout(200);
    const matrixHoveredBg = await matrixCell.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(matrixHoveredBg).toBe(matrixSelectedBg);

    // Advance to Scale question
    await page.locator('.slate-matrix-cell').nth(2).click();
    await page.getByRole('button', { name: /OK/i }).click();

    // 2. Scale cell: select "3" (auto-advances to Notes), go back so it stays selected on screen
    const scaleBtn = page.getByRole('radio', { name: '3' });
    await expect(scaleBtn).toBeVisible();
    await scaleBtn.click();
    await expect(page.getByText('Notes')).toBeVisible();

    await page.getByRole('button', { name: '← back', exact: true }).click();
    await expect(scaleBtn).toHaveClass(/slate-scale-cell--selected/);

    await page.mouse.move(10, 10);
    await page.waitForTimeout(200);
    const scaleSelectedBg = await scaleBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    await scaleBtn.hover();
    await page.waitForTimeout(200);
    const scaleHoveredBg = await scaleBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(scaleHoveredBg).toBe(scaleSelectedBg);
  });

  test('tall Matrix keeps column headers sticky while scrolled to the bottom', async ({ page }) => {
    const tallMatrixForm = {
      ...MATRIX_AND_SCALE_FORM,
      id: 'f_e2e_tall_matrix',
      schema: {
        ...MATRIX_AND_SCALE_FORM.schema,
        questions: [
          {
            id: 'q_tall',
            type: 'matrix',
            title: 'How do you feel about this scenario?',
            rows: Array.from({ length: 18 }, (_, i) => ({
              label: `Feeling statement ${i + 1}`,
              value: `r_${i + 1}`,
            })),
            columns: [
              { label: 'Adult', value: 'adult' },
              { label: 'Juvenile', value: 'juvenile' },
            ],
            multiple: true,
            required: false,
          },
          { id: 'thanks', type: 'thanks', title: 'Done' },
        ],
      },
    };

    await page.addInitScript((form) => {
      window.localStorage.setItem('slate-forms', JSON.stringify([form]));
    }, tallMatrixForm);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/forms/${tallMatrixForm.id}/preview`);

    const lastRow = page.getByText('Feeling statement 18');
    await expect(lastRow).toBeVisible();
    const beforeHeadY = (await page.locator('.slate-matrix-head').boundingBox())!.y;
    await lastRow.scrollIntoViewIfNeeded();

    const headBox = await page.locator('.slate-matrix-head').boundingBox();
    expect(headBox).not.toBeNull();
    // Scrolled up from resting position and stayed pinned inside the viewport (never < 0).
    expect(headBox!.y).toBeLessThan(beforeHeadY);
    expect(headBox!.y).toBeGreaterThanOrEqual(0);
    expect(headBox!.y).toBeLessThan(160);
  });
});
