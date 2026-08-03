const { chromium } = require("playwright");

let browserPromise = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({ 
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-setuid-sandbox'
      ]
    });
  }

  return browserPromise;
}

async function capturePreviewImage(normalizedUrl) {
  const browser = await getBrowser();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    // Set realistic user-agent to avoid blocking
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  try {
    // Set additional security headers to appear as legitimate browser
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'DNT': '1',
      'Referer': 'https://www.google.com/',
    });

    // Navigate to URL with timeout
    await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    // Wait for dynamic content to load
    await page.waitForTimeout(2000);

    // Capture screenshot
    const screenshot = await page.screenshot({
      type: "png",
      fullPage: false,
    });

    return `data:image/png;base64,${screenshot.toString("base64")}`;
  } catch (error) {
    throw new Error(`Failed to capture preview: ${error.message}`);
  } finally {
    await page.close();
  }
}

module.exports = {
  capturePreviewImage,
};
