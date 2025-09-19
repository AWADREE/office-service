import express from "express";
import dotenv from "dotenv";
import path from "path";
import documentsRouter from "./routes/documents.js";
import { logger } from "./utils/logger.js";
import { libreOfficeAvailable } from "./services/converters/libreOfficeConverter.js";

dotenv.config();

const app = express();
app.use(express.json({ limit: "256kb" }));

app.use("/documents", documentsRouter);

app.get("/health", async (_req, res) => {
  const libre = await libreOfficeAvailable(
    process.env.LIBREOFFICE_PATH || "soffice"
  );
  res.json({ ok: true, libreOffice: libre });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  logger.info({
    event: "server_started",
    port,
    templatesDir: path.resolve(process.env.TEMPLATES_DIR || "templates"),
  });
});
