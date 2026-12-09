import { test, expect } from '../../src/fixtures';
import { expectNoNewViolations } from '../../src/a11y';
import { LOGGED_OUT } from '../../src/auth';

// Tests in this file share baseline.json, so run them in order in one worker.
test.describe.configure({ mode: 'default' });

test.describe('Accessibility (WCAG 2.1 A/AA + best practices) @a11y', () => {
  test.describe('logged out', () => {
    test.use({ storageState: LOGGED_OUT });

    test('login page', async ({ page, loginPage }, testInfo) => {
      await loginPage.goto();
      await expect(loginPage.submit).toBeVisible();
      await expectNoNewViolations(page, 'login', testInfo);
    });
  });

  test('inventory page', async ({ page, inventory }, testInfo) => {
    await expect(inventory.items.first()).toBeVisible();
    await expectNoNewViolations(page, 'inventory', testInfo);
  });

  test('cart page', async ({ page, inventory, cartPage }, testInfo) => {
    await inventory.addToCart('Sauce Labs Backpack');
    await inventory.openCart();
    await expect(cartPage.items).toHaveCount(1);
    await expectNoNewViolations(page, 'cart', testInfo);
  });

  test('checkout information page', async ({ page, inventory, cartPage, checkoutPage }, testInfo) => {
    await inventory.addToCart('Sauce Labs Backpack');
    await inventory.openCart();
    await cartPage.checkout();
    await expect(checkoutPage.firstName).toBeVisible();
    await expectNoNewViolations(page, 'checkout', testInfo);
  });
});
