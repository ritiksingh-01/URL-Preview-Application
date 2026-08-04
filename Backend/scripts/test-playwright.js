const { chromium } = require("playwright");

async function testPlaywright(url) {
  console.log(`\nTesting Playwright for: ${url}`);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
    if (!response) {
      console.log("FAILED: No response received");
      return;
    }
    const status = response.status();
    console.log("Status:", status);
    const title = await page.title();
    console.log("Title:", title);
    if (status >= 400) {
      console.log(`FAILED: Status code ${status}`);
    } else {
      console.log("SUCCESS");
    }
  } catch (error) {
    console.log("FAILED:", error.message);
  } finally {
    if (browser) await browser.close();
  }
}

async function run() {
  await testPlaywright("https://example.com");
  await testPlaywright("https://www.justdial.com/Hyderabad/Dr-Sarita-Rao-Tx-Hospitals-Near-Masjid-Uppal-Bus-Stand-Bharath-Nagar-Colony-Uppal/040PXX40-XX40-231215200040-Y2E1_BZDET");
}

run();
