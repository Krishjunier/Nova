import { test, expect } from '@playwright/test';

test.describe('Scenario A: Authentication Flow', () => {
  test('User can register and login successfully', async ({ page }) => {
    // 1. Open registration
    await page.goto('/register');
    await expect(page.locator('h1')).toContainText('Create account');

    // 2. Submit invalid data
    await page.fill('input[name="password"]', 'short');
    await page.fill('input[name="password_confirm"]', 'different');
    await page.click('button[type="submit"]');
    await expect(page.locator('text=Passwords do not match')).toBeVisible();

    // 3. Submit valid registration
    const username = `user_${Date.now()}`;
    await page.fill('input[name="username"]', username);
    await page.fill('input[name="email"]', `${username}@example.com`);
    await page.fill('input[name="display_name"]', 'Test User');
    await page.fill('input[name="password"]', 'StrongPass123!');
    await page.fill('input[name="password_confirm"]', 'StrongPass123!');
    await page.click('button[type="submit"]');

    // 4. Redirects to /home
    await expect(page).toHaveURL(/\/home/);
  });
});
