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
    previewUrl: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

const urlModel = mongoose.model("savedUrls", urlSchema);

module.exports = urlModel;