# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: demo/sorting.spec.ts >> problem_user can sort products by price, low to high
- Location: tests/demo/sorting.spec.ts:6:5

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator:  getByTestId('inventory-item-price').first()
Expected: "$7.99"
Received: "$29.99"
Timeout:  2000ms

Call log:
  - Expect "toHaveText" getByTestId('inventory-item-price').first() with timeout 2000ms
  - waiting for getByTestId('inventory-item-price').first()
    21 × locator resolved to <div class="inventory_item_price" data-test="inventory-item-price">$29.99</div>
       - unexpected value "$29.99"

```

```yaml
- text: $29.99
```

# Test source

```ts
  1  | import { test, expect } from '../../src/fixtures';
  2  | import { users } from '../../src/data/users';
  3  | 
  4  | test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');
  5  | 
  6  | test('problem_user can sort products by price, low to high', async ({ loginPage, inventoryPage }) => {
  7  |   await loginPage.goto();
  8  |   await loginPage.login(users.problem);
  9  |   await inventoryPage.expectLoaded();
  10 |   await expect(inventoryPage.itemPrices).toHaveCount(6);
  11 | 
  12 |   await inventoryPage.sortBy('lohi');
  13 | 
> 14 |   await expect(inventoryPage.itemPrices.first()).toHaveText('$7.99', { timeout: 2_000 });
     |                                                  ^ Error: expect(locator).toHaveText(expected) failed
  15 | });
  16 | 
```