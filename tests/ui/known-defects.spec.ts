import { test, expect } from '../../src/fixtures';
import { users, shopper } from '../../src/data/users';
import { LOGGED_OUT } from '../../src/auth';

/*
 * Sauce Demo ships deliberate defects for problem_user and error_user.
 * Each test asserts the CORRECT behaviour and is marked test.fail(), so:
 *   - today it shows as "expected to fail" and the suite stays green;
 *   - if the defect is fixed, the test unexpectedly passes and the run goes red,
 *     prompting someone to remove the test.fail() marker.
 * Steps before the defect use normal assertions, so a broken locator fails
 * early on a different line instead of being mistaken for the known defect.
 * Defect assertions use a short timeout so expected failures don't each wait 5s.
 */
const DEFECT_TIMEOUT = { timeout: 2_000 };

test.use({ storageState: LOGGED_OUT });

test.describe('Known product defects', () => {
  test('problem_user: every product shows its own image', async ({ loginPage, inventoryPage }) => {
    test.fail(true, 'DEFECT: problem_user sees the same image for all six products');
    await loginPage.goto();
    await loginPage.login(users.problem);
    await inventoryPage.expectLoaded();

    const images = inventoryPage.items.getByRole('img');
    await expect(images).toHaveCount(6);
    const srcs = await images.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    expect(new Set(srcs).size, 'distinct product images').toBe(6);
  });

  test('problem_user: sorting by price orders the products', async ({ loginPage, inventoryPage }) => {
    test.fail(true, 'DEFECT: sorting has no effect for problem_user');
    await loginPage.goto();
    await loginPage.login(users.problem);
    await inventoryPage.expectLoaded();
    await expect(inventoryPage.itemPrices).toHaveCount(6);

    await inventoryPage.sortBy('lohi');
    await expect(inventoryPage.itemPrices.first()).toHaveText('$7.99', DEFECT_TIMEOUT);
  });

  test('problem_user: last name field keeps what was typed', async ({
    loginPage,
    inventoryPage,
    cartPage,
    checkoutPage,
  }) => {
    test.fail(true, 'DEFECT: typing a last name overwrites the First Name field');
    await loginPage.goto();
    await loginPage.login(users.problem);
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await expect(inventoryPage.cartBadge).toHaveText('1');
    await inventoryPage.openCart();
    await cartPage.checkout();

    await checkoutPage.firstName.fill(shopper.firstName);
    await expect(checkoutPage.firstName).toHaveValue(shopper.firstName);
    await checkoutPage.lastName.fill(shopper.lastName);
    await expect(checkoutPage.lastName).toHaveValue(shopper.lastName, DEFECT_TIMEOUT);
    await expect(checkoutPage.firstName).toHaveValue(shopper.firstName, DEFECT_TIMEOUT);
  });

  test('error_user: finishing checkout shows the confirmation', async ({
    page,
    loginPage,
    inventoryPage,
    cartPage,
    checkoutPage,
  }) => {
    test.fail(true, 'DEFECT: the Finish button does nothing for error_user');
    await loginPage.goto();
    await loginPage.login(users.error);
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await expect(inventoryPage.cartBadge).toHaveText('1');
    await inventoryPage.openCart();
    await cartPage.checkout();
    await checkoutPage.fillInfo(shopper);
    await expect(page).toHaveURL(/checkout-step-two/);

    await checkoutPage.finish();
    await expect(checkoutPage.completeHeader).toHaveText('Thank you for your order!', DEFECT_TIMEOUT);
  });
});
