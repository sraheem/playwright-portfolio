import { type Locator, type Page } from '@playwright/test';

/** Product detail page (inventory-item.html?id=N). */
export class ProductPage {
  /** The detail panel. Every locator below is scoped to it. */
  readonly container: Locator;
  readonly name: Locator;
  readonly price: Locator;
  readonly description: Locator;
  readonly backButton: Locator;

  constructor(page: Page) {
    // The detail page reuses the inventory list's test ids (inventory-item-name,
    // -price, -desc, even inventory-container). Sauce Demo changes the URL before
    // the list unmounts, so an unscoped getByTestId briefly matched all six
    // product cards and failed with a strict-mode violation. The element id is
    // the one thing only the detail page has.
    this.container = page.locator('#inventory_item_container');
    this.name = this.container.getByTestId('inventory-item-name');
    this.price = this.container.getByTestId('inventory-item-price');
    this.description = this.container.getByTestId('inventory-item-desc');
    this.backButton = page.getByTestId('back-to-products');
  }
}
