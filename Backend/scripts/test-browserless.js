const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const token = process.env.BROWSERLESS_TOKEN;
if (!token) {
  console.error("Error: BROWSERLESS_TOKEN not found in environment.");
  process.exit(1);
}

async function testScreenshot(url, filename) {
  console.log(`\nTesting URL: ${url}`);
  const endpoint = `https://chrome.browserless.io/screenshot?token=${token}`;
  
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        url: url,
        options: {
          type: "png",
          fullPage: false
        }
      })
    });
    
    console.log("Response status:", response.status);
    console.log("Response content-type:", response.headers.get("content-type"));
    
    if (!response.ok) {
      const errText = await response.text();
      console.error("Error response:", errText);
      return;
    }
    
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    console.log(`Buffer size: ${buffer.length} bytes`);
    
    const outputPath = path.join(__dirname, `../${filename}`);
    fs.writeFileSync(outputPath, buffer);
    console.log(`Screenshot saved to ${outputPath}`);
    
    if (buffer.length < 1000) {
      console.warn("WARNING: Saved file is suspiciously small. It might not be a valid screenshot.");
    }
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

async function run() {
  await testScreenshot("https://example.com", "debug-example.png");
  await testScreenshot("https://www.justdial.com/Hyderabad/Dr-Sarita-Rao-Tx-Hospitals-Near-Masjid-Uppal-Bus-Stand-Bharath-Nagar-Colony-Uppal/040PXX40-XX40-231215200040-Y2E1_BZDET", "debug-justdial.png");
}

run();
