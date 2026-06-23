/**
 * Shared constants for the GitLab MCP server.
 */

// Maximum response size in characters before truncation kicks in.
export const CHARACTER_LIMIT = 25000;

// Default and maximum page sizes for list operations.
export const DEFAULT_PER_PAGE = 20;
export const MAX_PER_PAGE = 100;

// Request timeout in milliseconds.
export const REQUEST_TIMEOUT_MS = 30000;

/**
 * Base URL of the self-hosted GitLab instance, e.g. "https://gitlab.example.com".
 * The "/api/v4" suffix is appended automatically by the client.
 */
export function getBaseUrl(): string {
  const raw = process.env.GITLAB_BASE_URL;
  if (!raw) {
    throw new Error(
      "GITLAB_BASE_URL environment variable is required (e.g. https://gitlab.example.com)"
    );
  }
  // Strip trailing slashes and an accidental /api/v4 suffix.
  return raw.replace(/\/+$/, "").replace(/\/api\/v4$/, "");
}

/**
 * Personal Access Token used to authenticate against the GitLab API.
 */
export function getToken(): string {
  const token = process.env.GITLAB_TOKEN;
  if (!token) {
    throw new Error("GITLAB_TOKEN environment variable is required");
  }
  return token;
}
