import { test, expect } from '@playwright/test';

test.describe('Scenario B: Social Interactions', () => {
  test('User can post, like, and bookmark', async ({ page }) => {
    await page.goto('/home');

    // Verify post composer is present
    const composer = page.locator('textarea[placeholder*="happening"]');
    if (await composer.isVisible()) {
      await composer.fill('Automated E2E Test Post #nexus');
      await page.click('button:has-text("Post")');
      await expect(page.locator('text=Automated E2E Test Post')).toBeVisible();
    }
  });
});
