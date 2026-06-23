#!/usr/bin/env node
/**
 * MCP server for a self-hosted GitLab instance.
 *
 * Exposes read-only tools for browsing projects and repositories: listing and
 * searching projects, project details, branches, commits, the repository file
 * tree, and reading file contents.
 *
 * Configuration (environment variables):
 *   GITLAB_BASE_URL  Base URL of the instance, e.g. https://gitlab.example.com
 *   GITLAB_TOKEN     Personal Access Token (scopes: read_api, read_repository)
 *   TRANSPORT        'stdio' (default) or 'http'
 *   PORT             Port for http transport (default 3000)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { registerProjectTools } from "./tools/projects.js";

function createServer(): McpServer {
  const server = new McpServer({
    name: "gitlab-mcp-server",
    version: "1.0.0",
  });
  registerProjectTools(server);
  return server;
}

function validateEnv(): void {
  const missing: string[] = [];
  if (!process.env.GITLAB_BASE_URL) missing.push("GITLAB_BASE_URL");
  if (!process.env.GITLAB_TOKEN) missing.push("GITLAB_TOKEN");
  if (missing.length > 0) {
    console.error(
      `ERROR: missing required environment variable(s): ${missing.join(", ")}`
    );
    console.error(
      "Set GITLAB_BASE_URL (e.g. https://gitlab.example.com) and GITLAB_TOKEN (a Personal Access Token)."
    );
    process.exit(1);
  }
}

async function runStdio(): Promise<void> {
  validateEnv();
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdio servers must log to stderr, never stdout.
  console.error("gitlab-mcp-server running via stdio");
}

async function runHttp(): Promise<void> {
  validateEnv();
  const app = express();
  app.use(express.json());

  app.post("/mcp", async (req, res) => {
    // New stateless transport per request to avoid request-id collisions.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => transport.close());
    const server = createServer();
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  const port = parseInt(process.env.PORT || "3000", 10);
  // Bind to localhost only for safety on local machines.
  app.listen(port, "127.0.0.1", () => {
    console.error(`gitlab-mcp-server running on http://127.0.0.1:${port}/mcp`);
  });
}

const transport = process.env.TRANSPORT || "stdio";
const main = transport === "http" ? runHttp : runStdio;
main().catch((error) => {
  console.error("Fatal server error:", error);
  process.exit(1);
});
