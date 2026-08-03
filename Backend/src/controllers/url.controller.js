const mongoose = require("mongoose");
const urlModel = require("../models/url.model");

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

function buildPreviewUrl(normalizedUrl) {
  return `https://api.microlink.io/?url=${encodeURIComponent(normalizedUrl)}&screenshot=true&meta=false&embed=screenshot.url`;
}

async function createUrlPreviewController(req, res) {
  const { url, previewUrl: clientPreviewUrl } = req.body;
  const normalizedUrl = normalizeUrl(url);

  if (!normalizedUrl) {
    return res.status(400).json({
      message: "Please provide a valid website URL.",
    });
  }

  const previewUrl = clientPreviewUrl || buildPreviewUrl(normalizedUrl);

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