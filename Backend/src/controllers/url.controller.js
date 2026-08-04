const mongoose = require("mongoose");
const urlModel = require("../models/url.model");
const { generatePreview } = require("../services/preview.service");

async function createUrlPreviewController(req, res) {
  const { url } = req.body;

  if (!url || !url.trim()) {
    return res.status(400).json({
      message: "Please provide a valid website URL.",
    });
  }

  try {
    const previewData = await generatePreview(url);

    const savedUrl = await urlModel.create({
      userId: req.user.id,
      url: previewData.url || url.trim(),
      previewType: previewData.type,
      previewUrl: previewData.previewUrl,
      title: previewData.title,
      description: previewData.description,
      image: previewData.image,
      favicon: previewData.favicon,
      hostname: previewData.hostname,
      previewProvider: previewData.provider,
    });

    return res.status(201).json({
      message: "URL preview saved successfully.",
      savedUrl,
    });
  } catch (error) {
    console.error("[PREVIEW_CONTROLLER_ERROR]", error.message);
    if (
      error.message.includes("Invalid URL") ||
      error.message.includes("protocols are allowed") ||
      error.message.includes("blocked") ||
      error.message.includes("Please provide a valid website")
    ) {
      return res.status(400).json({
        message: error.message,
      });
    }
    return res.status(500).json({
      message: "An internal server error occurred while processing the URL preview.",
    });
  }
}

async function getLivePreviewController(req, res) {
  const { url } = req.body;

  if (!url || !url.trim()) {
    return res.status(400).json({
      message: "Please provide a valid website URL.",
    });
  }

  try {
    const previewData = await generatePreview(url);
    return res.status(200).json({
      message: "Preview generated successfully.",
      preview: previewData,
    });
  } catch (error) {
    console.error("[LIVE_PREVIEW_ERROR]", error.message);
    return res.status(400).json({
      message: error.message || "Failed to generate website preview.",
    });
  }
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
  getLivePreviewController,
  getUrlPreviewsController,
  deleteUrlPreviewController,
};