const { Router } = require("express");
const authMiddleware = require("../middleware/auth.middleware");
const urlController = require("../controllers/url.controller");

const urlRouter = Router();

urlRouter.post("/", authMiddleware.authUser, urlController.createUrlPreviewController);
urlRouter.post("/preview", authMiddleware.authUser, urlController.getLivePreviewController);
urlRouter.get("/", authMiddleware.authUser, urlController.getUrlPreviewsController);
urlRouter.delete("/:id", authMiddleware.authUser, urlController.deleteUrlPreviewController);

module.exports = urlRouter;