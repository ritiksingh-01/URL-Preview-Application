const mongoose = require("mongoose");

const urlSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "users",
      required: true,
    },
    url: {
      type: String,
      required: true,
      trim: true,
    },
    previewType: {
      type: String,
      enum: ["screenshot", "metadata", "fallback"],
      default: "screenshot",
    },
    previewUrl: {
      type: String,
      required: false,
    },
    title: {
      type: String,
      default: "",
    },
    description: {
      type: String,
      default: "",
    },
    image: {
      type: String,
      default: "",
    },
    favicon: {
      type: String,
      default: "",
    },
    hostname: {
      type: String,
      default: "",
    },
    previewProvider: {
      type: String,
      enum: [
        "playwright",
        "puppeteer",
        "selenium",
        "crawlee",
        "browserless",
        "thumio",
        "microlink",
        "link-preview-js",
        "metadata",
        "fallback",
      ],
      default: "crawlee",
    },
  },
  {
    timestamps: true,
  },
);

const urlModel = mongoose.model("savedUrls", urlSchema);

module.exports = urlModel;