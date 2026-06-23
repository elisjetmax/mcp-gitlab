/**
 * Shared GitLab REST API v4 client and helpers.
 *
 * Centralizes authentication, base-URL handling, pagination, error
 * formatting and response sizing so individual tools stay thin.
 */

import axios, { AxiosError, AxiosRequestConfig } from "axios";
import {
  getBaseUrl,
  getToken,
  REQUEST_TIMEOUT_MS,
  CHARACTER_LIMIT,
} from "../constants.js";
import type { PaginatedResult } from "../types.js";

/** Output format shared by all tools. */
export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}

/**
 * Perform an authenticated request against the GitLab API.
 *
 * @param endpoint Path relative to /api/v4 (no leading slash needed).
 * @param method HTTP method.
 * @param params Query string parameters.
 * @param data Request body for write operations.
 * @returns The parsed response body plus the raw axios response headers.
 */
export async function gitlabRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  params?: Record<string, unknown>,
  data?: unknown
): Promise<{ data: T; headers: Record<string, string> }> {
  const baseUrl = getBaseUrl();
  const token = getToken();
  const url = `${baseUrl}/api/v4/${endpoint.replace(/^\/+/, "")}`;

  const config: AxiosRequestConfig = {
    method,
    url,
    params,
    data,
    timeout: REQUEST_TIMEOUT_MS,
    headers: {
      "PRIVATE-TOKEN": token,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    // Let us read GitLab's JSON error bodies instead of throwing on them blindly.
    validateStatus: (status) => status >= 200 && status < 300,
  };

  const response = await axios(config);
  return {
    data: response.data as T,
    headers: (response.headers ?? {}) as Record<string, string>,
  };
}

/**
 * Perform a paginated GET request and return one page plus pagination metadata.
 * GitLab returns pagination info in response headers (X-Total, X-Next-Page).
 */
export async function gitlabPaginatedRequest<T>(
  endpoint: string,
  params: Record<string, unknown>
): Promise<PaginatedResult<T>> {
  const { data, headers } = await gitlabRequest<T[]>(endpoint, "GET", params);
  const totalHeader = headers["x-total"];
  const nextPageHeader = headers["x-next-page"];

  return {
    items: data,
    total: totalHeader ? parseInt(totalHeader, 10) : null,
    nextPage: nextPageHeader ? parseInt(nextPageHeader, 10) || null : null,
  };
}

/**
 * Convert an unknown error (typically from axios) into a clear, actionable
 * message. Avoids leaking internal stack traces to the agent.
 */
export function handleApiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{ message?: unknown; error?: string }>;
    if (axiosErr.response) {
      const status = axiosErr.response.status;
      const body = axiosErr.response.data;
      const detail =
        (typeof body?.message === "string" && body.message) ||
        (typeof body?.error === "string" && body.error) ||
        "";
      switch (status) {
        case 401:
          return "Error: Authentication failed (401). Check that GITLAB_TOKEN is valid and not expired.";
        case 403:
          return "Error: Permission denied (403). The token lacks access to this resource or the required scope (need 'read_api' or 'api', plus 'read_repository' for file/tree access).";
        case 404:
          return "Error: Not found (404). Verify the project ID/path and that the ref or file path exists.";
        case 429:
          return "Error: Rate limit exceeded (429). Wait a moment before retrying.";
        default:
          return `Error: GitLab API request failed with status ${status}${detail ? ` — ${detail}` : ""}`;
      }
    }
    if (axiosErr.code === "ECONNABORTED") {
      return "Error: Request timed out. The GitLab instance may be slow or unreachable.";
    }
    if (axiosErr.code === "ENOTFOUND" || axiosErr.code === "ECONNREFUSED") {
      return "Error: Could not reach the GitLab instance. Check GITLAB_BASE_URL and network connectivity.";
    }
  }
  return `Error: Unexpected error — ${error instanceof Error ? error.message : String(error)}`;
}

/**
 * URL-encode a project identifier. GitLab accepts either a numeric ID or a
 * URL-encoded "namespace/project" path.
 */
export function encodeProjectId(projectId: string | number): string {
  return encodeURIComponent(String(projectId));
}

/**
 * Build a standard MCP tool result that includes both a text rendering and
 * structured content, truncating the text if it exceeds CHARACTER_LIMIT.
 */
export function buildResult(
  text: string,
  structuredContent: Record<string, unknown>
) {
  let finalText = text;
  if (finalText.length > CHARACTER_LIMIT) {
    finalText =
      finalText.slice(0, CHARACTER_LIMIT) +
      `\n\n[Output truncated at ${CHARACTER_LIMIT} characters. Use pagination (page/per_page) or narrower filters to see more.]`;
  }
  return {
    content: [{ type: "text" as const, text: finalText }],
    structuredContent,
  };
}

/** Build pagination metadata for inclusion in tool output. */
export function paginationMeta<T>(
  result: PaginatedResult<T>,
  page: number,
  perPage: number
) {
  return {
    page,
    per_page: perPage,
    count: result.items.length,
    total: result.total,
    has_more: result.nextPage !== null,
    next_page: result.nextPage,
  };
}
