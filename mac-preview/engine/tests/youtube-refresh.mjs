// Optional live regression against the local preview, using a disposable profile.
// Run node engine/tests/youtube-refresh.mjs with the engine dev dependencies and
// Playwright Chromium installed. Set NOVIX_TEST_CHROMIUM for another local binary.
// Use a real window. Headless Chromium can miss the startup theme change.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const port = Number(process.env.NOVIX_SHELL_PORT || 18986);
assert(Number.isInteger(port) && port > 0 && port < 65536);
const browser = await chromium.launch({
  headless: false, chromiumSandbox: true,
  executablePath: process.env.NOVIX_TEST_CHROMIUM || undefined,
  args: ['--mute-audio']
});

async function check(colorScheme) {
  const context = await browser.newContext({colorScheme, viewport: {width: 1366, height: 800}});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto('http://127.0.0.1:' + port + '/');
    const accept = page.locator('#nv-accept');
    if (await accept.count()) await accept.click();
    const documents = [];
    page.on('request', req => {
      if (!req.isNavigationRequest() || !req.url().includes('youtube.com')) return;
      if (req.frame().parentFrame()?.parentFrame() === page.mainFrame()) documents.push(req.url());
    });
    const target = page.waitForEvent('framenavigated', frame =>
      frame.parentFrame()?.parentFrame() === page.mainFrame() && frame.url().includes('youtube.com')
    );
    await page.locator('button[title="YouTube"]').click();
    const frame = await target;
    const search = frame.locator('input[name="search_query"]:visible').first();
    await search.waitFor();
    const start = await frame.evaluate(() => performance.timeOrigin);
    await search.fill('Novix refresh check');
    await page.waitForFunction(() => active.route?.committed);
    // The extra navigation can start after the first search box is interactive.
    await page.waitForTimeout(3000);
    assert.equal(documents.length, 1, 'YouTube loaded more than once');
    assert.equal(await frame.evaluate(() => performance.timeOrigin), start);
    assert.equal(await search.inputValue(), 'Novix refresh check');
    assert(await search.evaluate(el => el === document.activeElement), 'search lost focus');
    assert.equal(await frame.evaluate(() => document.documentElement.hasAttribute('dark')), colorScheme === 'dark');
    assert.equal(await page.locator('#topUrlInput').inputValue(), 'https://www.youtube.com/');

    await page.locator('button[title="Reload"]').click();
    await frame.waitForFunction(first => performance.timeOrigin !== first &&
      document.readyState === 'complete' && document.querySelector('input[name="search_query]'), start);
    await page.waitForTimeout(2000);
    assert.equal(documents.length, 2, 'manual Reload should add one document');
    assert(!documents.some(url => url.includes('themeRefresh')));
    await page.locator('button[title="Back"]').click();
    await page.locator('#homeHub').waitFor({state: 'visible'});
    console.log('PASS', colorScheme, 'one document, stable search and focus, manual Reload, one Back');
  } finally {
    await context.close();
  }
}

try {
  await check('dark');
  await check('light');
} finally {
  await browser.close();
}
