import express from "express";
import { renderDocument } from "../services/documentRenderer";
import { validateBody } from "../utils/validation";
import { ServiceError, httpStatusFor, isServiceError } from "../utils/errors";
import { logger } from "../utils/logger";
import { randomUUID } from "crypto";

const router = express.Router();

router.post("/render", async (req, res) => {
  const requestId = (req.headers["x-request-id"] as string) || randomUUID();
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
  } catch (e: any) {
    const code = isServiceError(e) ? e.code : "INTERNAL_ERROR";
    const status = httpStatusFor(code as any);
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
