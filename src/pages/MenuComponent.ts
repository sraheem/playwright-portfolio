import { type Locator, type Page } from '@playwright/test';

/** The burger menu shared by every logged-in page. */
export class MenuComponent {
  readonly openButton: Locator;
  readonly logoutLink: Locator;
  readonly resetLink: Locator;

  constructor(page: Page) {
    this.openButton = page.getByRole('button', { name: 'Open Menu' });
    this.logoutLink = page.getByTestId('logout-sidebar-link');
    this.resetLink = page.getByTestId('reset-sidebar-link');
  }

  async logout() {
    await this.openButton.click();
    await this.logoutLink.click();
  }

  async resetAppState() {
    await this.openButton.click();
    await this.resetLink.click();
  }
}
