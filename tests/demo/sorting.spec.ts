import { test, expect } from '../../src/fixtures';
import { users } from '../../src/data/users';

test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');

test('problem_user can sort products by price, low to high', async ({ loginPage, inventoryPage }) => {
  await loginPage.goto();
  await loginPage.login(users.problem);
  await inventoryPage.expectLoaded();
  await expect(inventoryPage.itemPrices).toHaveCount(6);

  await inventoryPage.sortBy('lohi');

  await expect(inventoryPage.itemPrices.first()).toHaveText('$7.99', { timeout: 2_000 });
});
