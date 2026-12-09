import { test, expect } from '../../src/fixtures';
import { type Booking, newBooking } from '../../src/api/BookingClient';

test.describe('Network mocking', () => {
  test('inventory still works when product images fail to load', async ({ page, inventoryPage }) => {
    const blocked: string[] = [];
    await page.route(/\.(jpg|jpeg|png|webp)(\?.*)?$/, async (route) => {
      blocked.push(route.request().url());
      await route.abort('failed');
    });

    await page.goto('/inventory.html');
    await inventoryPage.expectLoaded();

    // Guard against a vacuous pass: the route must actually have blocked images.
    expect(blocked.length).toBeGreaterThan(0);
    await expect(inventoryPage.itemNames).toHaveCount(6);
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await expect(inventoryPage.cartBadge).toHaveText('1');
  });

  test.describe('stubbed booking API', () => {
    const API = 'https://restful-booker.herokuapp.com';
    const cors = { 'Access-Control-Allow-Origin': '*' };

    // The browser calls the API from the shop's page; route.fulfill answers
    // instead of the real server. Playwright's API client (`request`) is not
    // routed, which is why this lives in a browser test.
    const fetchFromPage = (page: import('@playwright/test').Page, url: string) =>
      page.evaluate(async (u) => {
        const res = await fetch(u);
        return { status: res.status, body: await res.json() };
      }, url);

    test.beforeEach(async ({ inventory }) => {
      await expect(inventory.title).toBeVisible();
    });

    test('returns a typed stub instead of calling the real server', async ({ page }) => {
      // Typed as Booking: if the contract changes, this stub stops compiling.
      const stub: Booking = newBooking({ firstname: 'Stubbed', totalprice: 123 });
      let stubHits = 0;
      await page.route(`${API}/booking/*`, async (route) => {
        stubHits++;
        await route.fulfill({ status: 200, json: stub, headers: cors });
      });

      const res = await fetchFromPage(page, `${API}/booking/42`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(stub);
      // route.fulfill answers in the browser, so the request never leaves it.
      expect(stubHits).toBe(1);
    });

    test('simulates a 503 the real API never returns on demand', async ({ page }) => {
      await page.route(`${API}/booking/*`, (route) =>
        route.fulfill({ status: 503, json: { error: 'Service Unavailable' }, headers: cors }),
      );

      const res = await fetchFromPage(page, `${API}/booking/42`);

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: 'Service Unavailable' });
    });
  });
});
