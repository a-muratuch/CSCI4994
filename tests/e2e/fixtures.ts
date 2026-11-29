import { test as base, type Page } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

/**
 * Waits until React has revealed every streamed section of a freshly loaded
 * page. Until then React may keep a hidden server copy of the page in a
 * <div hidden id="S:…"> outside <main>, and if it renders its own copy first
 * it replaces elements (dropping focus). On slow CI runners this lasts a few
 * hundred milliseconds, so lookups could match two copies and focus could be
 * lost. Pages without streamed sections continue at once.
 */
export async function streamedContentSettled(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector('div[hidden][id^="S:"]'),
  );
}

/** `test` whose page waits for streamed content after goto and reload. */
export const test = base.extend({
  // Playwright's callback is named `provide`, not `use`, so the React hooks
  // lint rule does not mistake it for React's use().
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
