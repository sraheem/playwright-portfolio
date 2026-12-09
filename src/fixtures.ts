import { test as base } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';
import { InventoryPage } from './pages/InventoryPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { MenuComponent } from './pages/MenuComponent';
import { ProductPage } from './pages/ProductPage';
import { users } from './data/users';

type Pages = {
  loginPage: LoginPage;
  inventoryPage: InventoryPage;
  cartPage: CartPage;
  checkoutPage: CheckoutPage;
  menu: MenuComponent;
  productPage: ProductPage;
  /** Logs in through the UI. Use when the login itself is part of the test. */
  loggedIn: InventoryPage;
  /** Opens the inventory page using the saved session from the setup project (no UI login). */
  inventory: InventoryPage;
};

export const test = base.extend<Pages>({
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  inventoryPage: async ({ page }, use) => use(new InventoryPage(page)),
  cartPage: async ({ page }, use) => use(new CartPage(page)),
  checkoutPage: async ({ page }, use) => use(new CheckoutPage(page)),
  menu: async ({ page }, use) => use(new MenuComponent(page)),
  productPage: async ({ page }, use) => use(new ProductPage(page)),
  loggedIn: async ({ loginPage, inventoryPage }, use) => {
    await loginPage.goto();
    await loginPage.login(users.standard);
    await inventoryPage.expectLoaded();
    await use(inventoryPage);
  },
  inventory: async ({ page, inventoryPage }, use) => {
    await page.goto('/inventory.html');
    await inventoryPage.expectLoaded();
    await use(inventoryPage);
  },
});

export { expect } from '@playwright/test';
