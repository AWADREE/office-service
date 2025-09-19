import fs from "fs";
import path from "path";
import { TemplateMeta } from "../../types";
import { ServiceError } from "../../utils/errors";
import { logger } from "../../utils/logger";

interface Cache {
  registry?: Record<string, TemplateMeta>;
  mtimeMs?: number;
}
const cache: Cache = {};

export function loadRegistry(
  templatesDir: string
): Record<string, TemplateMeta> {
  const filePath = path.join(templatesDir, "templates.json");
  if (!fs.existsSync(filePath))
    throw new ServiceError("TEMPLATE_NOT_FOUND", "Template registry not found");
  const stat = fs.statSync(filePath);
  if (!cache.registry || cache.mtimeMs !== stat.mtimeMs) {
    cache.registry = JSON.parse(fs.readFileSync(filePath, "utf8"));
    cache.mtimeMs = stat.mtimeMs;
    logger.info({
      event: "registry_loaded",
      entries: Object.keys(cache.registry).length,
    });
  }
  return cache.registry!;
}
