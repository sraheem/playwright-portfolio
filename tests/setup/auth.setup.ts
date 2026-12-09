import { test as setup } from '../../src/fixtures';
import { users } from '../../src/data/users';
import { STANDARD_USER_STATE } from '../../src/auth';

// Runs once per test run, before any project that depends on `setup`.
setup('log in as standard_user and save storage state', async ({ page, loginPage, inventoryPage }) => {
  await loginPage.goto();
  await loginPage.login(users.standard);
  await inventoryPage.expectLoaded();
  await page.context().storageState({ path: STANDARD_USER_STATE });
});
