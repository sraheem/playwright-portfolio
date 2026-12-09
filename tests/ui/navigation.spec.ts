import { test, expect } from '../../src/fixtures';

test.describe('Session and navigation', () => {
  test('logout ends the session', async ({ page, inventory, menu, loginPage }) => {
    await expect(inventory.title).toBeVisible();
    await menu.logout();
    await expect(loginPage.submit).toBeVisible();

    // The session must really be gone, not just the page changed.
    await page.goto('/inventory.html');
    await loginPage.expectError("You can only access '/inventory.html' when you are logged in.");
  });

  test('product detail page matches the product card', async ({ page, inventory, productPage }) => {
    const card = inventory.items.first();
    const name = await card.getByTestId('inventory-item-name').innerText();
    const price = await card.getByTestId('inventory-item-price').innerText();

    await card.getByTestId('inventory-item-name').click();
    await expect(page).toHaveURL(/inventory-item\.html\?id=\d+/);
    await expect(productPage.name).toHaveText(name);
    await expect(productPage.price).toHaveText(price);
    await expect(productPage.description).not.toBeEmpty();

    await productPage.backButton.click();
    await inventory.expectLoaded();
  });

  test('cart survives a page reload', async ({ page, inventory, cartPage }) => {
    await inventory.addToCart('Sauce Labs Backpack');
    await inventory.addToCart('Sauce Labs Onesie');
    await page.reload();

    await expect(inventory.cartBadge).toHaveText('2');
    await inventory.openCart();
    await expect(cartPage.items).toHaveCount(2);
  });

  test('reset app state empties the cart', async ({ inventory, menu }) => {
    await inventory.addToCart('Sauce Labs Backpack');
    await expect(inventory.cartBadge).toHaveText('1');

    await menu.resetAppState();
    await expect(inventory.cartBadge).toBeHidden();
  });
});
