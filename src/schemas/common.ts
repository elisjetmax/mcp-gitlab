/**
 * Reusable Zod schema fragments shared across tools.
 */

import { z } from "zod";
import { ResponseFormat } from "../services/client.js";
import { DEFAULT_PER_PAGE, MAX_PER_PAGE } from "../constants.js";

export const responseFormatField = z
  .nativeEnum(ResponseFormat)
  .default(ResponseFormat.MARKDOWN)
  .describe(
    "Output format: 'markdown' for human-readable or 'json' for machine-readable"
  );

export const pageField = z
  .number()
  .int()
  .min(1)
  .default(1)
  .describe("Page number for pagination (1-based)");

export const perPageField = z
  .number()
  .int()
  .min(1)
  .max(MAX_PER_PAGE)
  .default(DEFAULT_PER_PAGE)
  .describe(`Results per page (1-${MAX_PER_PAGE}, default ${DEFAULT_PER_PAGE})`);

export const projectIdField = z
  .string()
  .min(1)
  .describe(
    "Project ID (numeric, e.g. '42') or URL-encoded path (e.g. 'mygroup/myrepo'). Path is accepted un-encoded; the server encodes it."
  );
