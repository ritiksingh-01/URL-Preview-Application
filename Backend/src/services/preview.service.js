const crypto = require("crypto");
const { chromium } = require("playwright");
const { Builder } = require("selenium-webdriver");
const chrome = require("selenium-webdriver/chrome");
const { Configuration, RequestQueue, PlaywrightCrawler } = require("crawlee");
const { getLinkPreview } = require("link-preview-js");
const dns = require("dns").promises;
const net = require("net");

// Configure Crawlee to NEVER write ./storage to disk (100% in-memory execution for cloud production)
Configuration.getGlobalConfig().set("persistStorage", false);

const BLOCKED_INDICATORS = [
  "captcha",
  "access denied",
  "403 forbidden",
  "security challenge",
  "cloudflare",
  "attention required!",
  "just a moment...",
];

// Phase 1: Fixed Block & Challenge Detection Helper
function isBlockedOrInvalidContent(title = "", bodyText = "") {
  const content = `${title} ${bodyText}`.toLowerCase();
  for (const indicator of BLOCKED_INDICATORS) {
    if (content.includes(indicator)) {
      return `Access restricted or challenge detected ("${indicator}")`;
    }
  }
  return null;
}

function sanitizeErrorMessage(msg = "") {
  let clean = (msg || "").replace(/D:.*\\uploads\\previews/g, "uploads/previews");
  if (process.env.BROWSERLESS_TOKEN) {
    clean = clean.replace(new RegExp(process.env.BROWSERLESS_TOKEN, "g"), "REDACTED_TOKEN");
  }
  return clean;
}

// Helper to check if IP is private/local
function isPrivateIP(ip) {
  if (!net.isIP(ip)) return false;

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (ip === "0.0.0.0") return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fe80:")) return true;
    if (normalized.startsWith("fc00:") || normalized.startsWith("fd00:")) return true;
    return false;
  }

  return false;
}

// Security & SSRF Validation
async function validateUrlSecurity(urlStr) {
  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch (e) {
    throw new Error("Invalid URL format");
  }

  const protocol = parsedUrl.protocol;
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS protocols are allowed.");
  }

  const hostname = parsedUrl.hostname;
  if (!hostname) {
    throw new Error("Hostname is missing.");
  }

  try {
    const addresses = await dns.resolve(hostname).catch(async () => {
      const lookupResult = await dns.lookup(hostname, { all: true });
      return lookupResult.map((r) => r.address);
    });

    for (const addr of addresses) {
      if (isPrivateIP(addr)) {
        throw new Error("Access to private/local network address is blocked.");
      }
    }
  } catch (err) {
    if (err.message.includes("Access to private/local network address is blocked")) {
      throw err;
    }
    throw new Error("Hostname resolution failed or host is unreachable.");
  }
}

// Format screenshot buffer as base64 Data URI for server & MongoDB persistence
function saveScreenshotLocally(buffer) {
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

// Phase 5 - 10: Adaptive Page Readiness Engine
async function waitForPreviewReady(page, options = {}) {
  const maxWait = options.maxWait || 4000;
  const pollInterval = options.pollInterval || 250;
  const startTime = Date.now();

  let lastHeight = 0;
  let stableCount = 0;

  while (Date.now() - startTime < maxWait) {
    const metrics = await page.evaluate(() => {
      const isReadyState = document.readyState === "interactive" || document.readyState === "complete";
      const textLength = document.body ? (document.body.innerText || "").trim().length : 0;
      const scrollHeight = document.documentElement ? document.documentElement.scrollHeight : 0;

      // Visible images in/near initial viewport
      const images = Array.from(document.querySelectorAll("img"));
      const viewportHeight = window.innerHeight || 800;
      const visibleImages = images.filter((img) => {
        const rect = img.getBoundingClientRect();
        return rect.top < viewportHeight * 1.5 && rect.bottom > 0;
      });

      let loadedCount = 0;
      for (const img of visibleImages) {
        if (img.complete && img.naturalWidth > 0) {
          loadedCount++;
        }
      }

      const imageRatio = visibleImages.length > 0 ? loadedCount / visibleImages.length : 1;

      return {
        isReadyState,
        textLength,
        scrollHeight,
        visibleImagesCount: visibleImages.length,
        imageRatio,
      };
    }).catch(() => null);

    if (metrics) {
      // Check layout stability
      if (Math.abs(metrics.scrollHeight - lastHeight) < 20) {
        stableCount++;
      } else {
        stableCount = 0;
      }
      lastHeight = metrics.scrollHeight;

      const isUsefulContent = metrics.textLength >= 100;
      const isImageReady = metrics.imageRatio >= 0.75;
      const isStable = stableCount >= 2;

      if (metrics.isReadyState && isUsefulContent && isStable && isImageReady) {
        break;
      }
    }

    await page.waitForTimeout(pollInterval);
  }

  // Phase 10: Font readiness bounded wait
  await Promise.race([
    page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
    page.waitForTimeout(600),
  ]).catch(() => {});

  return Date.now() - startTime;
}

// 1. Crawlee Screenshot Generator (Job-Isolated with Adaptive Readiness & Chrome Channel)
async function captureWithCrawlee(normalizedUrl) {
  const jobId = crypto.randomUUID();
  const urlObj = new URL(normalizedUrl);
  console.log(`[CRAWLEE_JOB_START] ${jobId} ${urlObj.hostname}`);

  let relativeScreenshotPath = null;
  let crawlError = null;
  let requestQueue = null;

  const startNav = Date.now();

  try {
    // Phase 3: Job isolation with unique RequestQueue
    requestQueue = await RequestQueue.open(`preview-${jobId}`);

    const crawler = new PlaywrightCrawler({
      requestQueue,
      maxRequestsPerCrawl: 1,
      maxRequestRetries: 0,
      launchContext: {
        launchOptions: {
          channel: "chrome",
          headless: true,
          args: ["--disable-gpu", "--no-sandbox"],
        },
      },
      async requestHandler({ page, response }) {
        if (!response || response.status() >= 400) {
          throw new Error(`HTTP status ${response ? response.status() : "none"}`);
        }

        const navDoneTime = Date.now() - startNav;
        console.log(`[CRAWLEE_NAVIGATION_DONE] ${jobId} ${navDoneTime}ms`);

        // Phase 6: Adaptive Readiness
        const readyDuration = await waitForPreviewReady(page, { maxWait: 4000, pollInterval: 250 });
        console.log(`[CRAWLEE_READY] ${jobId} ${readyDuration}ms`);

        const title = await page.title();
        const bodyText = await page.evaluate(() => (document.body ? document.body.innerText || "" : ""));

        // Phase 12: Content Validation
        const blockReason = isBlockedOrInvalidContent(title, bodyText);
        if (blockReason) {
          throw new Error(blockReason);
        }

        const buf = await page.screenshot({ type: "png" });
        if (buf.length < 15000) {
          throw new Error("Blank or white screenshot output (under 15KB)");
        }

        relativeScreenshotPath = saveScreenshotLocally(buf);
        console.log(`[CRAWLEE_SCREENSHOT_SUCCESS] ${jobId} ${Date.now() - startNav}ms (size: ${buf.length} bytes)`);
      },
      failedRequestHandler({ request, error }) {
        crawlError = error.message || "Crawlee request failed";
      },
    });

    await crawler.run([{ url: normalizedUrl, uniqueKey: jobId }]);
  } catch (err) {
    console.log(`[CRAWLEE_JOB_FAILED] ${jobId} ${sanitizeErrorMessage(err.message)}`);
    throw err;
  } finally {
    // Phase 21 & 22: Safe Job Resource Cleanup
    console.log(`[CRAWLEE_JOB_CLEANUP] ${jobId}`);
    if (requestQueue) {
      await requestQueue.drop().catch(() => {});
    }
  }

  if (!relativeScreenshotPath) {
    throw new Error(crawlError || "Crawlee failed to capture screenshot");
  }

  return relativeScreenshotPath;
}

// 2. Playwright Screenshot Generator (Fallback Engine)
async function captureWithPlaywright(normalizedUrl) {
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ["--disable-gpu", "--no-sandbox"] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const response = await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 5000,
    });

    if (!response || response.status() >= 400) {
      throw new Error(`HTTP status ${response ? response.status() : "none"}`);
    }

    await waitForPreviewReady(page, { maxWait: 2500, pollInterval: 250 });

    const title = await page.title();
    const bodyText = await page.evaluate(() => (document.body ? document.body.innerText || "" : ""));
    const blockReason = isBlockedOrInvalidContent(title, bodyText);
    if (blockReason) throw new Error(blockReason);

    const buf = await page.screenshot({ type: "png" });
    if (buf.length < 5000) {
      throw new Error("Blank or white screenshot output");
    }

    return saveScreenshotLocally(buf);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// 3. Selenium Screenshot Generator (Fallback Engine)
async function captureWithSelenium(normalizedUrl) {
  let driver;
  try {
    const options = new chrome.Options();
    options.addArguments("--headless=new", "--no-sandbox", "--disable-gpu", "--window-size=1280,800");

    driver = await new Builder().forBrowser("chrome").setChromeOptions(options).build();
    await driver.manage().setTimeouts({ pageLoad: 5000, script: 5000 });

    await driver.get(normalizedUrl);
    await driver.sleep(1000);

    const title = await driver.getTitle();
    const bodyText = await driver.executeScript(() => (document.body ? document.body.innerText || "" : ""));
    const blockReason = isBlockedOrInvalidContent(title, bodyText);
    if (blockReason) throw new Error(blockReason);

    const b64 = await driver.takeScreenshot();
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 5000) {
      throw new Error("Blank or white screenshot output");
    }

    return saveScreenshotLocally(buf);
  } finally {
    if (driver) await driver.quit().catch(() => {});
  }
}

// 4. Browserless Screenshot API Fallback
async function captureWithBrowserless(normalizedUrl) {
  const token = process.env.BROWSERLESS_TOKEN;
  if (!token) {
    throw new Error("BROWSERLESS_TOKEN environment variable is not configured");
  }

  const code = `
    export default async ({ page, context }) => {
      const { url } = context;
      await page.setViewport({ width: 1280, height: 800 });

      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 5000 });
      if (!response || response.status() >= 400) throw new Error("HTTP Status Error " + (response ? response.status() : "none"));

      const title = await page.title();
      const bodyText = await page.evaluate(() => (document.body ? document.body.innerText || "" : ""));
      const indicators = ["captcha", "access denied", "403 forbidden", "security challenge", "cloudflare", "attention required!"];
      for (const ind of indicators) {
        if (title.toLowerCase().includes(ind) || bodyText.toLowerCase().includes(ind)) {
          throw new Error("Target page returned access denied or challenge: " + ind);
        }
      }

      await new Promise(resolve => setTimeout(resolve, 600));
      const screenshot = await page.screenshot({ type: "png" });

      return {
        data: screenshot.toString("base64"),
        type: "text/plain"
      };
    };
  `;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `https://chrome.browserless.io/function?token=${token}&stealth=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code, context: { url: normalizedUrl } }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      let cleanError = errText;
      try {
        const parsed = JSON.parse(errText);
        cleanError = parsed.error || errText;
      } catch (e) {}
      throw new Error(`Browserless error: ${cleanError}`);
    }

    const base64Data = await response.text();
    const buffer = Buffer.from(base64Data, "base64");
    if (buffer.length < 5000) {
      throw new Error("Browserless returned blank screenshot");
    }
    return saveScreenshotLocally(buffer);
  } finally {
    clearTimeout(timeoutId);
  }
}

// 5. link-preview-js Extractor
async function extractWithLinkPreviewJs(normalizedUrl) {
  const data = await getLinkPreview(normalizedUrl, {
    timeout: 3000,
  });

  const title = data.title || "";
  const description = data.description || "";
  const blockReason = isBlockedOrInvalidContent(title, description);
  if (blockReason) throw new Error(blockReason);

  if (!title && (!data.images || data.images.length === 0)) {
    throw new Error("No title or images extracted by link-preview-js");
  }

  const urlObj = new URL(normalizedUrl);
  return {
    title: title || urlObj.hostname,
    description: description,
    image: data.images && data.images.length > 0 ? data.images[0] : "",
    favicon: data.favicons && data.favicons.length > 0 ? data.favicons[0] : `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    hostname: urlObj.hostname,
    url: normalizedUrl,
  };
}

// Meta parsing helper
function parseMetadataFromHtml(html, targetUrl) {
  const urlObj = new URL(targetUrl);

  const getMetaTag = (nameOrProp) => {
    const metaRegex = /<meta\s+[^>]*>/gi;
    let match;
    while ((match = metaRegex.exec(html)) !== null) {
      const tag = match[0];
      const hasNameOrProp = new RegExp(`(?:name|property)\\s*=\\s*["']${nameOrProp}["']`, "i").test(tag);
      if (hasNameOrProp) {
        const contentMatch = tag.match(/content\s*=\s*["']([^"']*)["']/i);
        if (contentMatch) return contentMatch[1];
      }
    }
    return "";
  };

  const getFavicon = () => {
    const linkRegex = /<link\s+[^>]*>/gi;
    let match;
    while ((match = linkRegex.exec(html)) !== null) {
      const tag = match[0];
      const isIcon = /rel\s*=\s*["'](?:shortcut\s+)?icon["']/i.test(tag);
      if (isIcon) {
        const hrefMatch = tag.match(/href\s*=\s*["']([^"']*)["']/i);
        if (hrefMatch) return hrefMatch[1];
      }
    }
    return "";
  };

  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].trim() : "";

  const title = getMetaTag("og:title") || getMetaTag("twitter:title") || pageTitle;
  const description = getMetaTag("og:description") || getMetaTag("description") || getMetaTag("twitter:description") || "";
  const image = getMetaTag("og:image") || getMetaTag("twitter:image") || "";
  const favicon = getFavicon();

  let resolvedImage = image;
  if (image && !image.startsWith("http://") && !image.startsWith("https://") && !image.startsWith("data:")) {
    resolvedImage = new URL(image, targetUrl).toString();
  }

  let resolvedFavicon = favicon;
  if (favicon && !favicon.startsWith("http://") && !favicon.startsWith("https://") && !favicon.startsWith("data:")) {
    resolvedFavicon = new URL(favicon, targetUrl).toString();
  } else if (!favicon) {
    resolvedFavicon = `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`;
  }

  return {
    title: title || urlObj.hostname,
    description,
    image: resolvedImage,
    favicon: resolvedFavicon,
    hostname: urlObj.hostname,
    url: targetUrl,
  };
}

// 6. Native Metadata Preview Fallback (Phase 20: Fixed Metadata Validation Bug)
async function extractMetadata(normalizedUrl) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(normalizedUrl, {
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`HTTP error ${response.status}`);

    const html = await response.text();
    const parsed = parseMetadataFromHtml(html, normalizedUrl);

    // Phase 20: Validate parsed metadata title & description properly
    const blockReason = isBlockedOrInvalidContent(parsed.title, parsed.description || html.substring(0, 1000));
    if (blockReason) throw new Error(blockReason);

    return parsed;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Phase 19: Testing Pipeline Order (Crawlee -> Playwright -> Selenium -> Browserless -> link-preview-js -> Metadata -> Fallback)
async function generatePreview(url) {
  const trimmedUrl = url?.trim();
  let normalizedUrl = null;
  try {
    normalizedUrl = new URL(trimmedUrl).toString();
  } catch (err) {
    try {
      normalizedUrl = new URL(`https://${trimmedUrl}`).toString();
    } catch (e) {
      throw new Error("Please provide a valid website URL.");
    }
  }

  await validateUrlSecurity(normalizedUrl);

  const urlObj = new URL(normalizedUrl);
  console.log(`\n[PREVIEW_START] ${urlObj.hostname}`);

  // 1. Crawlee (Primary Engine for testing)
  console.log("[PREVIEW] Trying Crawlee");
  try {
    const relativeScreenshotPath = await captureWithCrawlee(normalizedUrl);
    console.log("[CRAWLEE_SUCCESS]");
    return {
      type: "screenshot",
      provider: "crawlee",
      previewUrl: relativeScreenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[CRAWLEE_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 2. Playwright
  console.log("[PREVIEW] Trying Playwright");
  try {
    const relativeScreenshotPath = await captureWithPlaywright(normalizedUrl);
    console.log("[PLAYWRIGHT_SUCCESS]");
    return {
      type: "screenshot",
      provider: "playwright",
      previewUrl: relativeScreenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[PLAYWRIGHT_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 3. Selenium
  console.log("[PREVIEW] Trying Selenium");
  try {
    const relativeScreenshotPath = await captureWithSelenium(normalizedUrl);
    console.log("[SELENIUM_SUCCESS]");
    return {
      type: "screenshot",
      provider: "selenium",
      previewUrl: relativeScreenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[SELENIUM_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 4. Browserless
  console.log("[PREVIEW] Trying Browserless");
  try {
    const relativeScreenshotPath = await captureWithBrowserless(normalizedUrl);
    console.log("[BROWSERLESS_SUCCESS]");
    return {
      type: "screenshot",
      provider: "browserless",
      previewUrl: relativeScreenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[BROWSERLESS_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 5. link-preview-js
  console.log("[PREVIEW] Trying link-preview-js");
  try {
    const previewData = await extractWithLinkPreviewJs(normalizedUrl);
    console.log("[LINK_PREVIEW_SUCCESS]");
    return {
      type: "metadata",
      provider: "link-preview-js",
      previewUrl: previewData.image || previewData.favicon,
      title: previewData.title,
      description: previewData.description,
      image: previewData.image,
      favicon: previewData.favicon,
      hostname: previewData.hostname,
    };
  } catch (error) {
    console.log(`[LINK_PREVIEW_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 6. Metadata
  console.log("[PREVIEW] Trying metadata");
  try {
    const metadata = await extractMetadata(normalizedUrl);
    console.log("[METADATA_SUCCESS]");
    return {
      type: "metadata",
      provider: "metadata",
      previewUrl: metadata.image || metadata.favicon,
      title: metadata.title,
      description: metadata.description,
      image: metadata.image,
      favicon: metadata.favicon,
      hostname: metadata.hostname,
    };
  } catch (error) {
    console.log(`[METADATA_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 7. Fallback
  console.log("[FALLBACK_CREATED]");
  return {
    type: "fallback",
    provider: "fallback",
    title: urlObj.hostname,
    hostname: urlObj.hostname,
    favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
  };
}

module.exports = {
  generatePreview,
  validateUrlSecurity,
};