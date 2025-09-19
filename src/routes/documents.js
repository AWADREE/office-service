import express from "express";
import { renderDocument } from "../services/documentRenderer.js";
import { validateBody } from "../utils/validation.js";
import { httpStatusFor, isServiceError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { randomUUID } from "crypto";

const router = express.Router();

router.post("/render", async (req, res) => {
  const requestId = req.headers["x-request-id"] || randomUUID();
  res.setHeader("X-Request-ID", requestId);
  const started = Date.now();
  try {
    const body = validateBody(req.body);
    const { file_template, data, options } = body;
    const result = await renderDocument(
      file_template,
      data || {},
      options?.strict !== false
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${result.filename}"`
    );
    if (result.pdfPath) {
      return res.sendFile(result.pdfPath, (err) => {
        if (err) logger.error({ requestId, err });
      });
    }
    res.end(result.pdfBuffer);
  } catch (e) {
    const code = isServiceError(e) ? e.code : "INTERNAL_ERROR";
    const status = httpStatusFor(code);
    logger.error({ requestId, code, msg: e.message });
    res.status(status).json({ error: { code, message: e.message, requestId } });
  } finally {
    logger.info({
      requestId,
      event: "request_complete",
      ms: Date.now() - started,
    });
  }
});

export default router;
