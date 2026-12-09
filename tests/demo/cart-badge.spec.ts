import { test, expect } from '../../src/fixtures';

test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');

test('cart badge counts the item just added', async ({ page, loggedIn }) => {
  await loggedIn.addToCart('Sauce Labs Backpack');

  await expect(page.getByTestId('shopping-cart-badges')).toHaveText('1', { timeout: 2_000 });
});
