import { test as base, type Page } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

// After a page loads, wait until React has finished swapping in the streamed
// content. Before that, a hidden copy of the page can still be in the DOM.
export async function streamedContentSettled(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector('div[hidden][id^="S:"]'),
  );
}

export const test = base.extend({
  // Named `provide` instead of `use` so the React hooks lint rule ignores it.
  page: async ({ page }, provide) => {
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args: Parameters<Page["goto"]>) => {
      const response = await goto(...args);
      await streamedContentSettled(page);
      return response;
    };
    page.reload = async (...args: Parameters<Page["reload"]>) => {
      const response = await reload(...args);
      await streamedContentSettled(page);
      return response;
    };
    await provide(page);
  },
});
