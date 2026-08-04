const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const token = process.env.BROWSERLESS_TOKEN;
if (!token) {
  console.error("Error: BROWSERLESS_TOKEN not found in environment.");
  process.exit(1);
}

const code = `
export default async ({ page, context }) => {
  const { url } = context;
  
  // Set user agent and headers
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36");
  await page.setExtraHTTPHeaders({
    "Accept-Language": "en-US,en;q=0.9"
  });
  await page.setViewport({ width: 1440, height: 900 });

  const response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 20000
  });

  if (!response) {
    throw new Error("No response received");
  }

  const status = response.status();
  if (status >= 400) {
    throw new Error("HTTP Status Error: " + status);
  }

  const title = await page.title();
  const content = await page.content();

  if (
    title.toLowerCase().includes("access denied") ||
    title.toLowerCase().includes("attention required") ||
    title.toLowerCase().includes("just a moment") ||
    content.includes("captcha") ||
    content.includes("Access Denied") ||
    content.includes("403 Forbidden") ||
    content.includes("security challenge") ||
    content.includes("Cloudflare") ||
    content.includes("Attention Required!")
  ) {
    throw new Error("Target page returned access denied or CAPTCHA: " + title);
  }

  await new Promise(resolve => setTimeout(resolve, 1500));
  const screenshot = await page.screenshot({ type: "png" });

  return {
    data: screenshot.toString("base64"),
    type: "text/plain"
  };
};
`;

async function runTest(url, filename) {
  console.log(`\nTesting URL via Browserless function: ${url}`);
  const endpoint = `https://chrome.browserless.io/function?token=${token}`;
  
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        code: code,
        context: { url }
      })
    });
    
    console.log("Response status:", response.status);
    
    if (!response.ok) {
      const errText = await response.text();
      console.error("Error response:", errText);
      return;
    }
    
    const base64Data = await response.text();
    const buffer = Buffer.from(base64Data, "base64");
    console.log(`Buffer size: ${buffer.length} bytes`);
    
    const outputPath = path.join(__dirname, `../${filename}`);
    fs.writeFileSync(outputPath, buffer);
    console.log(`Screenshot saved to ${outputPath}`);
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

async function main() {
  await runTest("https://example.com", "debug-function-example.png");
  await runTest("https://www.justdial.com/Hyderabad/Dr-Sarita-Rao-Tx-Hospitals-Near-Masjid-Uppal-Bus-Stand-Bharath-Nagar-Colony-Uppal/040PXX40-XX40-231215200040-Y2E1_BZDET", "debug-function-justdial.png");
}

main();
