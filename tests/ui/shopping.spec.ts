import { test, expect } from '../../src/fixtures';
import { shopper } from '../../src/data/users';

const BACKPACK = 'Sauce Labs Backpack';
const BIKE_LIGHT = 'Sauce Labs Bike Light';

test.describe('Shopping', () => {
  test('cart badge tracks add and remove', async ({ inventory }) => {
    await inventory.addToCart(BACKPACK);
    await inventory.addToCart(BIKE_LIGHT);
    await expect(inventory.cartBadge).toHaveText('2');
    await inventory.removeFromCart(BACKPACK);
    await expect(inventory.cartBadge).toHaveText('1');
  });

  test('sorts by price low to high and high to low', async ({ inventory }) => {
    await inventory.sortBy('lohi');
    const asc = await inventory.prices();
    expect(asc).toEqual([...asc].sort((a, b) => a - b));

    await inventory.sortBy('hilo');
    const desc = await inventory.prices();
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
  });

  test('completes checkout end to end @smoke', async ({ inventory, cartPage, checkoutPage, page }) => {
    await inventory.addToCart(BACKPACK);
    await inventory.addToCart(BIKE_LIGHT);
    await inventory.openCart();
    await expect(cartPage.items).toHaveCount(2);

    await cartPage.checkout();
    await checkoutPage.fillInfo(shopper);
    // Backpack $29.99 + Bike Light $9.99
    await expect(checkoutPage.subtotal).toHaveText('Item total: $39.98');

    await checkoutPage.finish();
    await expect(checkoutPage.completeHeader).toHaveText('Thank you for your order!');
    await expect(page).toHaveURL(/checkout-complete/);
  });

  test('checkout requires a postal code', async ({ inventory, cartPage, checkoutPage }) => {
    await inventory.addToCart(BACKPACK);
    await inventory.openCart();
    await cartPage.checkout();
    await checkoutPage.fillInfo({ ...shopper, postalCode: '' });
    await expect(checkoutPage.error).toContainText('Postal Code is required');
  });
});
