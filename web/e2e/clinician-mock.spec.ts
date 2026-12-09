import { expect, test } from '@playwright/test';

async function assertFits(page: import('@playwright/test').Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('Mock 预览：急诊摘要、回放切换与平板/窄屏布局', async ({ page }) => {
  await page.goto('/clinician?mock=1');
  await expect(page.getByRole('heading', { name: '急诊核对' })).toBeVisible();
  await expect(page.getByText('待核对 6 段')).toBeVisible();
  await page.getByRole('button', { name: /过敏 3-1/ }).click();
  await expect(page.getByRole('heading', { name: '患者存在药物过敏史。' })).toBeVisible();
  await page.locator('.clip-list').getByRole('button', { name: /1-3/ }).click();
  await expect(page.getByText(/校订失败，已保留原文/)).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 768 });
  await assertFits(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await assertFits(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: '演示回放', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'CSL-Clinic 演示回放' })).toBeVisible();
  await expect(page.getByText('演示数据').first()).toBeVisible();
  await page.getByRole('button', { name: '下一段', exact: true }).click();
  await expect(page.getByRole('heading', { name: '患者昨日开始服用退烧药。' })).toBeVisible();
  await expect(page.getByText(/不写入 MySQL/)).toBeVisible();

  await page.getByRole('button', { name: '退出回放', exact: true }).click();
  await expect(page.getByRole('heading', { name: '当前问诊' })).toBeVisible();
});
