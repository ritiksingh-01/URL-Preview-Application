const mongoose = require("mongoose");
const urlModel = require("../models/url.model");
const { capturePreviewImage } = require("../services/preview.service");

function normalizeUrl(inputUrl) {
  const trimmedUrl = inputUrl?.trim();

  if (!trimmedUrl) {
    return null;
  }

  try {
    return new URL(trimmedUrl).toString();
  } catch (error) {
    try {
      return new URL(`https://${trimmedUrl}`).toString();
    } catch (fallbackError) {
      return null;
    }
  }
}

function isValidUrl(urlString) {
  try {
    const url = new URL(urlString);
    
    // Prevent SSRF attacks - block private/internal URLs
    const hostname = url.hostname.toLowerCase();
    const protocol = url.protocol;

    // Block private IP ranges and localhost
    const privateIpPattern = /^(localhost|127\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.|0\.0\.0\.0|::1|\[::\]|fc00:|fd00:)$/i;
    if (privateIpPattern.test(hostname)) {
      return false;
    }

    // Block file protocol and other dangerous protocols
    if (!['http:', 'https:'].includes(protocol)) {
      return false;
    }

    return true;
  } catch (error) {
    return false;
  }
}

async function createUrlPreviewController(req, res) {
  const { url } = req.body;
  const normalizedUrl = normalizeUrl(url);

  if (!normalizedUrl) {
    return res.status(400).json({
      message: "Please provide a valid website URL.",
    });
  }

  // SECURITY: Validate URL to prevent SSRF attacks
  if (!isValidUrl(normalizedUrl)) {
    return res.status(403).json({
      message: "Access to this URL is not allowed for security reasons.",
    });
  }

  let previewUrl = null;

  try {
    // Capture preview using Playwright with proper headers
    previewUrl = await capturePreviewImage(normalizedUrl);
  } catch (error) {
    console.error("Preview capture error:", error.message);
    return res.status(500).json({
      message: "Failed to capture preview. The website may be blocking automated access or may be unreachable.",
      error: error.message,
    });
  }

  const savedUrl = await urlModel.create({
    userId: req.user.id,
    url: normalizedUrl,
    previewUrl,
  });

  return res.status(201).json({
    message: "URL preview saved successfully.",
    savedUrl,
  });
}

async function getUrlPreviewsController(req, res) {
  const savedUrls = await urlModel
    .find({ userId: req.user.id })
    .sort({ createdAt: -1 });

  return res.status(200).json({
    message: "Saved URL previews fetched successfully.",
    savedUrls,
  });
}

async function deleteUrlPreviewController(req, res) {
  const id = req.params.id || req.body?.id;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Please provide a valid saved URL id.",
    });
  }

  const deletedUrl = await urlModel.findOneAndDelete({
    _id: id,
    userId: req.user.id,
  });

  if (!deletedUrl) {
    return res.status(404).json({
      message: "Saved URL not found.",
    });
  }

  return res.status(200).json({
    message: "Saved URL deleted successfully.",
    deletedUrl,
  });
}

module.exports = {
  createUrlPreviewController,
  getUrlPreviewsController,
  deleteUrlPreviewController,
};
