const { chromium } = require("playwright");
const dns = require("dns").promises;
const net = require("net");
const fs = require("fs");
const path = require("path");

let browserPromise = null;

// Helper to check if IP is private/local
function isPrivateIP(ip) {
  if (!net.isIP(ip)) return false;

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    // 127.0.0.0/8
    if (parts[0] === 127) return true;
    // 10.0.0.0/8
    if (parts[0] === 10) return true;
    // 172.16.0.0/12
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    // 192.168.0.0/16
    if (parts[0] === 192 && parts[1] === 168) return true;
    // 169.254.0.0/16 (link-local)
    if (parts[0] === 169 && parts[1] === 254) return true;
    // 0.0.0.0
    if (ip === "0.0.0.0") return true;

    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    // fe80::/10 (Link-local)
    if (normalized.startsWith("fe80:")) return true;
    // fc00::/7 (Unique local)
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

  // Resolve hostname to IP addresses
  try {
    const addresses = await dns.resolve(hostname).catch(async () => {
      // Fallback to lookup (e.g. for localhost)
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

// Browser management helper to handle crashes/disconnects
async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      args: ["--disable-gpu", "--no-sandbox"],
    }).then((browser) => {
      browser.on("disconnected", () => {
        console.log("[PLAYWRIGHT] Browser disconnected. Resetting browser promise.");
        browserPromise = null;
      });
      return browser;
    }).catch((err) => {
      browserPromise = null;
      throw err;
    });
  }

  return browserPromise;
}

// Local image saving helper
function saveScreenshotLocally(buffer) {
  const uploadsDir = path.join(__dirname, "../../uploads/previews");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  const filename = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}.png`;
  const relativePath = `/uploads/previews/${filename}`;
  const fullPath = path.join(uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return relativePath;
}

// Local Playwright Screenshot Generator
async function captureWithPlaywright(normalizedUrl) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    locale: "en-US",
    extraHTTPHeaders: {
      "Accept-Language": "en-US,en;q=0.9",
    },
  });

  const page = await context.newPage();

  try {
    // Intercept only navigation and redirects for SSRF check (ignores subresources like images, JS, CSS, CDN resources)
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.isNavigationRequest()) {
        const reqUrl = request.url();
        try {
          await validateUrlSecurity(reqUrl);
          await route.continue();
        } catch (error) {
          console.log(`[SSRF Blocked in Playwright] Navigation to ${reqUrl} aborted:`, error.message);
          await route.abort("blockedbyclient");
        }
      } else {
        await route.continue();
      }
    });

    const response = await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });

    if (!response) {
      throw new Error("No response received from target URL");
    }

    const status = response.status();
    if (status >= 400) {
      throw new Error(`HTTP status code ${status}`);
    }

    const content = await page.content();
    if (
      content.includes("captcha") ||
      content.includes("Access Denied") ||
      content.includes("security challenge") ||
      content.includes("Cloudflare") ||
      content.includes("Attention Required!")
    ) {
      throw new Error("Page content contains CAPTCHA or anti-bot challenge page");
    }

    await page.waitForTimeout(1500);

    const screenshotBuffer = await page.screenshot({
      type: "png",
      fullPage: false,
    });

    return saveScreenshotLocally(screenshotBuffer);
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

// Browserless Screenshot API Fallback (runs in a single request via /function)
async function captureWithBrowserless(normalizedUrl) {
  const token = process.env.BROWSERLESS_TOKEN;
  if (!token) {
    throw new Error("BROWSERLESS_TOKEN environment variable is not configured");
  }

  const code = `
    export default async ({ page, context }) => {
      const { url } = context;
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

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(
      `https://chrome.browserless.io/function?token=${token}&stealth=true`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: code,
          context: { url: normalizedUrl },
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      let cleanError = "Request failed";
      try {
        const parsed = JSON.parse(errText);
        cleanError = parsed.error || errText;
      } catch (e) {
        cleanError = errText;
      }
      // Strip out token traces if any
      throw new Error(`Browserless error: ${cleanError}`);
    }

    const base64Data = await response.text();
    const buffer = Buffer.from(base64Data, "base64");
    return saveScreenshotLocally(buffer);
  } finally {
    clearTimeout(timeoutId);
  }
}

// Meta parsing helper
function parseMetadataFromHtml(html, targetUrl) {
  const urlObj = new URL(targetUrl);

  // Robust parsing helper for meta tags
  const getMetaTag = (nameOrProp) => {
    const metaRegex = /<meta\s+[^>]*>/gi;
    let match;
    while ((match = metaRegex.exec(html)) !== null) {
      const tag = match[0];
      const hasNameOrProp = new RegExp(
        `(?:name|property)\\s*=\\s*["']${nameOrProp}["']`,
        "i"
      ).test(tag);
      if (hasNameOrProp) {
        const contentMatch = tag.match(/content\s*=\s*["']([^"']*)["']/i);
        if (contentMatch) {
          return contentMatch[1];
        }
      }
    }
    return "";
  };

  // Robust parsing helper for favicon
  const getFavicon = () => {
    const linkRegex = /<link\s+[^>]*>/gi;
    let match;
    while ((match = linkRegex.exec(html)) !== null) {
      const tag = match[0];
      const isIcon = /rel\s*=\s*["'](?:shortcut\s+)?icon["']/i.test(tag);
      if (isIcon) {
        const hrefMatch = tag.match(/href\s*=\s*["']([^"']*)["']/i);
        if (hrefMatch) {
          return hrefMatch[1];
        }
      }
    }
    return "";
  };

  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].trim() : "";

  const title = getMetaTag("og:title") || getMetaTag("twitter:title") || pageTitle;
  const description =
    getMetaTag("og:description") ||
    getMetaTag("description") ||
    getMetaTag("twitter:description") ||
    "";
  const image = getMetaTag("og:image") || getMetaTag("twitter:image") || "";
  const favicon = getFavicon();

  // Resolve relative URLs
  let resolvedImage = image;
  if (
    image &&
    !image.startsWith("http://") &&
    !image.startsWith("https://") &&
    !image.startsWith("data:")
  ) {
    resolvedImage = new URL(image, targetUrl).toString();
  }

  let resolvedFavicon = favicon;
  if (
    favicon &&
    !favicon.startsWith("http://") &&
    !favicon.startsWith("https://") &&
    !favicon.startsWith("data:")
  ) {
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

// Metadata Preview Fallback
async function extractMetadata(normalizedUrl) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000); // 8 seconds timeout
  try {
    const response = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      },
    });

    if (!response.ok) {
      throw new Error(`Metadata fetch HTTP error: ${response.status}`);
    }

    const html = await response.text();
    return parseMetadataFromHtml(html, normalizedUrl);
  } finally {
    clearTimeout(timeoutId);
  }
}

// Master preview generation pipeline
async function generatePreview(url) {
  // 1. Normalize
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

  // 2. Security validation (SSRF)
  await validateUrlSecurity(normalizedUrl);

  const urlObj = new URL(normalizedUrl);
  console.log(`\n[PREVIEW_START] ${urlObj.hostname}`);

  // 3. Playwright screenshot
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
    // Log safe error reason (e.g. net::ERR_HTTP2_PROTOCOL_ERROR or status codes)
    const safeError = error.message.replace(/D:.*\\uploads\\previews/g, "uploads/previews");
    console.log(`[PLAYWRIGHT_FAILED] ${safeError}`);
  }

  // 4. Browserless screenshot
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
    // Log safe error reason, redacting token if present
    let safeError = error.message;
    if (process.env.BROWSERLESS_TOKEN) {
      safeError = safeError.replace(new RegExp(process.env.BROWSERLESS_TOKEN, "g"), "REDACTED_TOKEN");
    }
    console.log(`[BROWSERLESS_FAILED] ${safeError}`);
  }

  // 5. Metadata extraction
  console.log("[PREVIEW] Trying metadata");
  try {
    const metadata = await extractMetadata(normalizedUrl);
    console.log("[METADATA_SUCCESS]");
    return {
      type: "metadata",
      provider: "metadata",
      previewUrl: metadata.image || metadata.favicon, // fallback previewUrl for backward compatibility
      title: metadata.title,
      description: metadata.description,
      image: metadata.image,
      favicon: metadata.favicon,
      hostname: metadata.hostname,
    };
  } catch (error) {
    console.log(`[METADATA_FAILED] ${error.message}`);
  }

  // 6. Generic Fallback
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