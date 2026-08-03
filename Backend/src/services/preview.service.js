const { chromium } = require("playwright-chromium");

let browserPromise = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({ headless: true });
  }

  return browserPromise;
}

async function capturePreviewImage(normalizedUrl) {
  const browser = await getBrowser();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
  });

  try {
    await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    await page.waitForTimeout(1500);

    const screenshot = await page.screenshot({
      type: "png",
      fullPage: false,
    });

    return `data:image/png;base64,${screenshot.toString("base64")}`;
  } finally {
    await page.close();
  }
}

module.exports = {
  capturePreviewImage,
};