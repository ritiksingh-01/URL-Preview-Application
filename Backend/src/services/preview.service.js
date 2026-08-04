const crypto = require("crypto");
const { chromium } = require("playwright");
const { Builder } = require("selenium-webdriver");
const chrome = require("selenium-webdriver/chrome");
const { Configuration, RequestQueue, PlaywrightCrawler } = require("crawlee");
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
  "edgesuite.net",
  "reference #",
  "you don't have permission to access",
  "akamai",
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

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:122.0) Gecko/20100101 Firefox/122.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36 Edg/121.0.0.0",
];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// 1. Crawlee Screenshot Generator (Job-Isolated with Adaptive Readiness, Stealth & Chrome Channel)
async function captureWithCrawlee(normalizedUrl) {
  const jobId = crypto.randomUUID();
  const urlObj = new URL(normalizedUrl);
  const userAgent = getRandomUserAgent();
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
          args: [
            "--disable-gpu",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-blink-features=AutomationControlled",
            `--user-agent=${userAgent}`,
          ],
        },
      },
      async requestHandler({ page, response }) {
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "webdriver", { get: () => undefined });
        }).catch(() => {});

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

// 2. Playwright Screenshot Generator (Fallback Engine with Stealth)
async function captureWithPlaywright(normalizedUrl) {
  let browser;
  const userAgent = getRandomUserAgent();
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
        `--user-agent=${userAgent}`,
      ],
    });
    const context = await browser.newContext({
      userAgent,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    }).catch(() => {});

    const response = await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 6000,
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

// 3. Selenium Screenshot Generator (Fallback Engine with Stealth)
async function captureWithSelenium(normalizedUrl) {
  let driver;
  const userAgent = getRandomUserAgent();
  try {
    const options = new chrome.Options();
    options.addArguments(
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-blink-features=AutomationControlled",
      `--user-agent=${userAgent}`,
      "--window-size=1280,800"
    );

    driver = await new Builder().forBrowser("chrome").setChromeOptions(options).build();
    await driver.manage().setTimeouts({ pageLoad: 6000, script: 6000 });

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

// 4. Browserless Screenshot API Fallback (with Anti-Bot Content Validation)
async function captureWithBrowserless(normalizedUrl) {
  const token = process.env.BROWSERLESS_TOKEN;
  if (!token) {
    throw new Error("BROWSERLESS_TOKEN environment variable is not configured");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);
  try {
    const code = `
      export default async ({ page, context }) => {
        const { url } = context;
        await page.setViewport({ width: 1280, height: 800 });
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 6000 });
        if (!response || response.status() >= 400) {
          throw new Error("HTTP Status Error " + (response ? response.status() : "none"));
        }
        const title = await page.title();
        const bodyText = await page.evaluate(() => (document.body ? document.body.innerText || "" : ""));
        const indicators = [
          "captcha",
          "access denied",
          "403 forbidden",
          "security challenge",
          "cloudflare",
          "attention required!",
          "just a moment...",
          "edgesuite.net",
          "reference #",
          "you don't have permission to access",
          "akamai"
        ];
        for (const ind of indicators) {
          if (title.toLowerCase().includes(ind) || bodyText.toLowerCase().includes(ind)) {
            throw new Error("Target page returned access denied or challenge: " + ind);
          }
        }
        await new Promise(resolve => setTimeout(resolve, 600));
        const screenshot = await page.screenshot({ type: "png", encoding: "base64" });
        return { data: screenshot, type: "text/plain" };
      };
    `;

    const funcResponse = await fetch(
      `https://chrome.browserless.io/function?token=${token}&stealth=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code, context: { url: normalizedUrl } }),
        signal: controller.signal,
      }
    );

    if (!funcResponse.ok) {
      const errText = await funcResponse.text();
      let cleanError = errText;
      try {
        const parsed = JSON.parse(errText);
        cleanError = parsed.error || errText;
      } catch (e) {}
      throw new Error(`Browserless error: ${cleanError}`);
    }

    const json = await funcResponse.json().catch(async () => {
      const rawText = await funcResponse.text();
      return { data: rawText };
    });

    let buffer;
    if (typeof json.data === "string" && json.data.includes(",")) {
      const nums = json.data.split(",").map(Number);
      buffer = Buffer.from(nums);
    } else if (typeof json.data === "string") {
      buffer = Buffer.from(json.data, "base64");
    } else {
      throw new Error("Invalid response payload from Browserless function");
    }

    if (buffer.length < 5000 || buffer.slice(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("Browserless returned invalid PNG screenshot buffer");
    }
    return saveScreenshotLocally(buffer);
  } finally {
    clearTimeout(timeoutId);
  }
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

// 5. Native Metadata Preview Fallback (Phase 20: Fixed Metadata Validation Bug)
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

// Smart slug metadata extractor for URLs where live scraping is blocked by anti-bot WAFs
function extractSmartSlugMetadata(urlStr) {
  try {
    const urlObj = new URL(urlStr);
    const pathname = urlObj.pathname;
    const segments = pathname.split("/").filter(Boolean);

    let title = "";
    let description = "";

    // Justdial specific slug structure: /City/Business-Name-Details/ID
    if (urlObj.hostname.includes("justdial.com")) {
      if (segments.length >= 2) {
        const city = segments[0];
        const rawName = segments[1].replace(/-\d+.*$/, "").replace(/-/g, " ").trim();
        if (rawName) {
          title = `${rawName} (${city})`;
          description = `Justdial listing for ${rawName} in ${city}.`;
        }
      }
    }

    // Generic slug parser for any website path
    if (!title && segments.length > 0) {
      const lastSlug = segments[segments.length - 1];
      const cleanSlug = lastSlug.replace(/[-_]/g, " ").replace(/\.[a-z0-9]+$/i, "").trim();
      if (cleanSlug.length >= 3 && !/^\d+$/.test(cleanSlug)) {
        title = cleanSlug.charAt(0).toUpperCase() + cleanSlug.slice(1);
      }
    }

    if (!title) {
      title = urlObj.hostname;
    }

    return {
      title,
      description,
      hostname: urlObj.hostname,
      favicon: `https://www.google.com/s2/favicons?domain=${urlObj.hostname}&sz=128`,
      url: urlStr,
    };
  } catch (err) {
    return null;
  }
}

// Pipeline Order (Crawlee -> Playwright -> Selenium -> Browserless -> Thum.io -> Metadata -> Smart Slug -> Fallback)

// Cloud Screenshot Engine: works on cloud servers that have no local Chrome installed
async function captureWithThumIo(normalizedUrl) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);
  try {
    const thumUrl = `https://image.thum.io/get/width/1280/crop/800/${normalizedUrl}`;
    const res = await fetch(thumUrl, { signal: controller.signal });
    if (!res.ok) throw new Error(`Thum.io HTTP status ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("image")) {
      throw new Error(`Thum.io returned non-image content-type: ${contentType}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length < 5000) {
      throw new Error("Thum.io returned empty screenshot");
    }
    return `data:image/png;base64,${buffer.toString("base64")}`;
  } finally {
    clearTimeout(timeoutId);
  }
}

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

  // 1. Crawlee
  // Tries to capture a real screenshot. Content validation inside rejects
  // blank pages and "Access Denied" responses from WAF-protected sites.
  console.log("[PREVIEW] Trying Crawlee");
  try {
    const screenshotPath = await captureWithCrawlee(normalizedUrl);
    console.log("[CRAWLEE_SUCCESS]");
    return {
      type: "screenshot",
      provider: "crawlee",
      previewUrl: screenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[CRAWLEE_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 2. Playwright
  // Independent browser instance with different stealth fingerprint.
  console.log("[PREVIEW] Trying Playwright");
  try {
    const screenshotPath = await captureWithPlaywright(normalizedUrl);
    console.log("[PLAYWRIGHT_SUCCESS]");
    return {
      type: "screenshot",
      provider: "playwright",
      previewUrl: screenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[PLAYWRIGHT_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 3. Selenium
  // Different browser driver stack — different network fingerprint from Playwright.
  console.log("[PREVIEW] Trying Selenium");
  try {
    const screenshotPath = await captureWithSelenium(normalizedUrl);
    console.log("[SELENIUM_SUCCESS]");
    return {
      type: "screenshot",
      provider: "selenium",
      previewUrl: screenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[SELENIUM_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 4. Browserless
  // Cloud browser service with its own IP pool — different origin from local engines.
  console.log("[PREVIEW] Trying Browserless");
  try {
    const screenshotPath = await captureWithBrowserless(normalizedUrl);
    console.log("[BROWSERLESS_SUCCESS]");
    return {
      type: "screenshot",
      provider: "browserless",
      previewUrl: screenshotPath,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[BROWSERLESS_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 5. Thum.io
  // External screenshot CDN — uses its own dedicated IP range.
  // Content-type validation rejects non-image (HTML error pages).
  console.log("[PREVIEW] Trying Thum.io");
  try {
    const screenshotDataUri = await captureWithThumIo(normalizedUrl);
    console.log("[THUMIO_SUCCESS]");
    return {
      type: "screenshot",
      provider: "thumio",
      previewUrl: screenshotDataUri,
      title: urlObj.hostname,
      hostname: urlObj.hostname,
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
    };
  } catch (error) {
    console.log(`[THUMIO_FAILED] ${sanitizeErrorMessage(error.message)}`);
  }

  // 6. Native Metadata (HTTP fetch + HTML parsing — no browser needed)
  // Works for sites that serve HTML openly but block headless browsers.
  console.log("[PREVIEW] Trying Metadata");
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

  // 7. Smart Slug Extractor
  // Last resort for WAF-restricted URLs (e.g. Justdial deep listing pages).
  // Reads structured info from the URL path itself — no HTTP request needed.
  console.log("[PREVIEW] Trying Smart Slug Extractor");
  try {
    const smartMeta = extractSmartSlugMetadata(normalizedUrl);
    if (smartMeta && smartMeta.title && smartMeta.title !== urlObj.hostname) {
      console.log("[SLUG_EXTRACTOR_SUCCESS]");
      return {
        type: "metadata",
        provider: "metadata",
        previewUrl: smartMeta.favicon,
        title: smartMeta.title,
        description: smartMeta.description,
        favicon: smartMeta.favicon,
        hostname: smartMeta.hostname,
      };
    }
  } catch (err) {
    console.log(`[SLUG_EXTRACTOR_FAILED] ${err.message}`);
  }

  // 8. Fallback — always returns something, never crashes the request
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