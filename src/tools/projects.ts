/**
 * Project and repository tools for the GitLab MCP server.
 *
 * Covers: listing/searching projects, project details, branches, commits,
 * repository tree (file listing) and reading file contents.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ResponseFormat,
  gitlabRequest,
  gitlabPaginatedRequest,
  handleApiError,
  encodeProjectId,
  buildResult,
  paginationMeta,
} from "../services/client.js";
import {
  responseFormatField,
  pageField,
  perPageField,
  projectIdField,
} from "../schemas/common.js";
import type {
  GitLabProject,
  GitLabBranch,
  GitLabCommit,
  GitLabTreeItem,
  GitLabFile,
} from "../types.js";

/* -------------------------------------------------------------------------- */
/* Formatting helpers                                                          */
/* -------------------------------------------------------------------------- */

function formatProjectSummary(p: GitLabProject): Record<string, unknown> {
  return {
    id: p.id,
    name: p.name,
    path_with_namespace: p.path_with_namespace,
    description: p.description,
    default_branch: p.default_branch,
    visibility: p.visibility,
    archived: p.archived,
    star_count: p.star_count,
    forks_count: p.forks_count,
    last_activity_at: p.last_activity_at,
    web_url: p.web_url,
  };
}

function projectToMarkdown(p: GitLabProject): string {
  const lines = [
    `## ${p.name} (${p.path_with_namespace})`,
    `- **ID**: ${p.id}`,
    `- **Default branch**: ${p.default_branch ?? "—"}`,
    `- **Visibility**: ${p.visibility}${p.archived ? " (archived)" : ""}`,
    `- **Stars**: ${p.star_count} · **Forks**: ${p.forks_count}`,
    `- **Last activity**: ${p.last_activity_at}`,
    `- **URL**: ${p.web_url}`,
  ];
  if (p.description) lines.splice(1, 0, `> ${p.description}`);
  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/* Schemas                                                                     */
/* -------------------------------------------------------------------------- */

const ListProjectsSchema = z
  .object({
    search: z
      .string()
      .optional()
      .describe("Filter projects by name or path (case-insensitive substring)"),
    owned: z
      .boolean()
      .default(false)
      .describe("Limit to projects owned by the authenticated user"),
    membership: z
      .boolean()
      .default(false)
      .describe("Limit to projects the authenticated user is a member of"),
    order_by: z
      .enum(["id", "name", "path", "created_at", "updated_at", "last_activity_at"])
      .default("last_activity_at")
      .describe("Field to sort by"),
    sort: z.enum(["asc", "desc"]).default("desc").describe("Sort direction"),
    page: pageField,
    per_page: perPageField,
    response_format: responseFormatField,
  })
  .strict();

const GetProjectSchema = z
  .object({
    project_id: projectIdField,
    response_format: responseFormatField,
  })
  .strict();

const ListBranchesSchema = z
  .object({
    project_id: projectIdField,
    search: z
      .string()
      .optional()
      .describe("Filter branches by name (substring match)"),
    page: pageField,
    per_page: perPageField,
    response_format: responseFormatField,
  })
  .strict();

const ListCommitsSchema = z
  .object({
    project_id: projectIdField,
    ref_name: z
      .string()
      .optional()
      .describe("Branch, tag, or commit SHA to list commits from (default: project default branch)"),
    path: z
      .string()
      .optional()
      .describe("Only commits touching this file path"),
    since: z
      .string()
      .optional()
      .describe("Only commits after this ISO 8601 date, e.g. '2026-01-01T00:00:00Z'"),
    until: z
      .string()
      .optional()
      .describe("Only commits before this ISO 8601 date"),
    page: pageField,
    per_page: perPageField,
    response_format: responseFormatField,
  })
  .strict();

const GetCommitSchema = z
  .object({
    project_id: projectIdField,
    sha: z.string().min(1).describe("Commit SHA, short SHA, branch or tag name"),
    response_format: responseFormatField,
  })
  .strict();

const ListTreeSchema = z
  .object({
    project_id: projectIdField,
    path: z
      .string()
      .default("")
      .describe("Directory path inside the repo (default: root)"),
    ref: z
      .string()
      .optional()
      .describe("Branch, tag, or commit SHA (default: project default branch)"),
    recursive: z
      .boolean()
      .default(false)
      .describe("Recurse into subdirectories"),
    page: pageField,
    per_page: perPageField,
    response_format: responseFormatField,
  })
  .strict();

const GetFileSchema = z
  .object({
    project_id: projectIdField,
    file_path: z
      .string()
      .min(1)
      .describe("Path to the file inside the repo, e.g. 'src/index.ts'"),
    ref: z
      .string()
      .optional()
      .describe("Branch, tag, or commit SHA (default: project default branch)"),
    response_format: responseFormatField,
  })
  .strict();

type ListProjectsInput = z.infer<typeof ListProjectsSchema>;
type GetProjectInput = z.infer<typeof GetProjectSchema>;
type ListBranchesInput = z.infer<typeof ListBranchesSchema>;
type ListCommitsInput = z.infer<typeof ListCommitsSchema>;
type GetCommitInput = z.infer<typeof GetCommitSchema>;
type ListTreeInput = z.infer<typeof ListTreeSchema>;
type GetFileInput = z.infer<typeof GetFileSchema>;

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

/* -------------------------------------------------------------------------- */
/* Registration                                                                */
/* -------------------------------------------------------------------------- */

export function registerProjectTools(server: McpServer): void {
  // ---- gitlab_list_projects ------------------------------------------------
  server.registerTool(
    "gitlab_list_projects",
    {
      title: "List / Search GitLab Projects",
      description: `List or search projects (repositories) on the GitLab instance.

Use this to discover projects by name, or to enumerate projects you own or are a member of. Read-only.

Args:
  - search (string, optional): Filter by project name/path substring
  - owned (boolean): Only projects owned by the authenticated user (default: false)
  - membership (boolean): Only projects the user is a member of (default: false)
  - order_by ('id'|'name'|'path'|'created_at'|'updated_at'|'last_activity_at'): Sort field (default: last_activity_at)
  - sort ('asc'|'desc'): Sort direction (default: desc)
  - page (number): Page number, 1-based (default: 1)
  - per_page (number): Results per page, 1-100 (default: 20)
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: A list of project summaries (id, name, path_with_namespace, default_branch, visibility, stars, last activity, web_url) plus pagination metadata (page, per_page, total, has_more, next_page).

Examples:
  - "Find the project called backend-api" -> search="backend-api"
  - "List repos I own" -> owned=true
  - Don't use to read file contents (use gitlab_get_file).`,
      inputSchema: ListProjectsSchema,
      annotations: READ_ONLY,
    },
    async (params: ListProjectsInput) => {
      try {
        const result = await gitlabPaginatedRequest<GitLabProject>("projects", {
          search: params.search,
          owned: params.owned || undefined,
          membership: params.membership || undefined,
          order_by: params.order_by,
          sort: params.sort,
          page: params.page,
          per_page: params.per_page,
        });

        if (result.items.length === 0) {
          return buildResult(
            params.search
              ? `No projects found matching '${params.search}'.`
              : "No projects found.",
            { projects: [], ...paginationMeta(result, params.page, params.per_page) }
          );
        }

        const summaries = result.items.map(formatProjectSummary);
        const meta = paginationMeta(result, params.page, params.per_page);
        const structured = { projects: summaries, ...meta };

        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }

        const header = `# Projects${params.search ? ` matching '${params.search}'` : ""}\n\nShowing ${result.items.length}${meta.total != null ? ` of ${meta.total}` : ""} (page ${meta.page})`;
        const body = result.items.map(projectToMarkdown).join("\n\n");
        const footer = meta.has_more
          ? `\n\n_More results available — request page ${meta.next_page}._`
          : "";
        return buildResult(`${header}\n\n${body}${footer}`, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_get_project --------------------------------------------------
  server.registerTool(
    "gitlab_get_project",
    {
      title: "Get GitLab Project Details",
      description: `Get detailed information about a single project (repository).

Args:
  - project_id (string): Numeric ID (e.g. '42') or path (e.g. 'mygroup/myrepo')
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: Project details including id, name, path_with_namespace, description, default_branch, visibility, archived, star/fork counts, clone URLs, and web_url.

Examples:
  - "Show details for project mygroup/backend" -> project_id="mygroup/backend"
  - "What's the default branch of project 42?" -> project_id="42"`,
      inputSchema: GetProjectSchema,
      annotations: READ_ONLY,
    },
    async (params: GetProjectInput) => {
      try {
        const { data } = await gitlabRequest<GitLabProject>(
          `projects/${encodeProjectId(params.project_id)}`
        );
        const structured = {
          ...formatProjectSummary(data),
          ssh_url_to_repo: data.ssh_url_to_repo,
          http_url_to_repo: data.http_url_to_repo,
          namespace: data.namespace?.full_path,
        };
        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const md = `${projectToMarkdown(data)}\n- **Clone (HTTPS)**: ${data.http_url_to_repo ?? "—"}\n- **Clone (SSH)**: ${data.ssh_url_to_repo ?? "—"}`;
        return buildResult(md, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_list_branches ------------------------------------------------
  server.registerTool(
    "gitlab_list_branches",
    {
      title: "List GitLab Repository Branches",
      description: `List branches of a project's repository.

Args:
  - project_id (string): Numeric ID or path
  - search (string, optional): Filter branches by name substring
  - page (number): Page number (default: 1)
  - per_page (number): Results per page, 1-100 (default: 20)
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: Branch list with name, default/protected/merged flags, and the tip commit (short_id, title, author, date), plus pagination metadata.

Examples:
  - "List branches of mygroup/app" -> project_id="mygroup/app"
  - "Find branches containing 'release'" -> project_id=..., search="release"`,
      inputSchema: ListBranchesSchema,
      annotations: READ_ONLY,
    },
    async (params: ListBranchesInput) => {
      try {
        const result = await gitlabPaginatedRequest<GitLabBranch>(
          `projects/${encodeProjectId(params.project_id)}/repository/branches`,
          { search: params.search, page: params.page, per_page: params.per_page }
        );

        const branches = result.items.map((b) => ({
          name: b.name,
          default: b.default,
          protected: b.protected,
          merged: b.merged,
          commit: {
            short_id: b.commit?.short_id,
            title: b.commit?.title,
            author_name: b.commit?.author_name,
            authored_date: b.commit?.authored_date,
          },
        }));
        const meta = paginationMeta(result, params.page, params.per_page);
        const structured = { branches, ...meta };

        if (result.items.length === 0) {
          return buildResult("No branches found.", structured);
        }
        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const body = result.items
          .map((b) => {
            const tags = [
              b.default ? "default" : null,
              b.protected ? "protected" : null,
              b.merged ? "merged" : null,
            ]
              .filter(Boolean)
              .join(", ");
            return `- **${b.name}**${tags ? ` (${tags})` : ""} — ${b.commit?.short_id} ${b.commit?.title} _(${b.commit?.author_name})_`;
          })
          .join("\n");
        return buildResult(`# Branches\n\n${body}`, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_list_commits -------------------------------------------------
  server.registerTool(
    "gitlab_list_commits",
    {
      title: "List GitLab Repository Commits",
      description: `List commits in a project's repository, optionally filtered by ref, path or date range.

Args:
  - project_id (string): Numeric ID or path
  - ref_name (string, optional): Branch, tag or SHA (default: project default branch)
  - path (string, optional): Only commits touching this file path
  - since (string, optional): ISO 8601 lower bound, e.g. '2026-01-01T00:00:00Z'
  - until (string, optional): ISO 8601 upper bound
  - page (number): Page number (default: 1)
  - per_page (number): Results per page, 1-100 (default: 20)
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: Commit list with short_id, title, author_name, authored_date and web_url, plus pagination metadata.

Examples:
  - "Recent commits on main" -> project_id=..., ref_name="main"
  - "Commits to README.md since Jan 1" -> path="README.md", since="2026-01-01T00:00:00Z"`,
      inputSchema: ListCommitsSchema,
      annotations: READ_ONLY,
    },
    async (params: ListCommitsInput) => {
      try {
        const result = await gitlabPaginatedRequest<GitLabCommit>(
          `projects/${encodeProjectId(params.project_id)}/repository/commits`,
          {
            ref_name: params.ref_name,
            path: params.path,
            since: params.since,
            until: params.until,
            page: params.page,
            per_page: params.per_page,
          }
        );

        const commits = result.items.map((c) => ({
          short_id: c.short_id,
          title: c.title,
          author_name: c.author_name,
          authored_date: c.authored_date,
          web_url: c.web_url,
        }));
        const meta = paginationMeta(result, params.page, params.per_page);
        const structured = { commits, ...meta };

        if (result.items.length === 0) {
          return buildResult("No commits found for the given filters.", structured);
        }
        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const body = result.items
          .map((c) => `- \`${c.short_id}\` ${c.title} — _${c.author_name}_, ${c.authored_date}`)
          .join("\n");
        const footer = meta.has_more ? `\n\n_More available — page ${meta.next_page}._` : "";
        return buildResult(`# Commits\n\n${body}${footer}`, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_get_commit ---------------------------------------------------
  server.registerTool(
    "gitlab_get_commit",
    {
      title: "Get GitLab Commit Details",
      description: `Get detailed information about a single commit, including stats.

Args:
  - project_id (string): Numeric ID or path
  - sha (string): Commit SHA, short SHA, branch or tag name
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: Commit details — full id, short_id, title, full message, author/committer name and dates, line-change stats (additions/deletions/total) and web_url.

Examples:
  - "Show commit abc1234 in mygroup/app" -> project_id="mygroup/app", sha="abc1234"`,
      inputSchema: GetCommitSchema,
      annotations: READ_ONLY,
    },
    async (params: GetCommitInput) => {
      try {
        const { data } = await gitlabRequest<GitLabCommit>(
          `projects/${encodeProjectId(params.project_id)}/repository/commits/${encodeURIComponent(params.sha)}`,
          "GET",
          { stats: true }
        );
        const structured = {
          id: data.id,
          short_id: data.short_id,
          title: data.title,
          message: data.message,
          author_name: data.author_name,
          author_email: data.author_email,
          authored_date: data.authored_date,
          committed_date: data.committed_date,
          stats: data.stats,
          web_url: data.web_url,
        };
        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const stats = data.stats
          ? `\n- **Changes**: +${data.stats.additions} / -${data.stats.deletions} (${data.stats.total} total)`
          : "";
        const md = `# Commit ${data.short_id}\n\n**${data.title}**\n\n- **Author**: ${data.author_name} <${data.author_email}>\n- **Authored**: ${data.authored_date}\n- **Committed**: ${data.committed_date}${stats}\n- **URL**: ${data.web_url ?? "—"}\n\n\`\`\`\n${data.message}\n\`\`\``;
        return buildResult(md, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_list_repository_tree -----------------------------------------
  server.registerTool(
    "gitlab_list_repository_tree",
    {
      title: "List GitLab Repository Files (Tree)",
      description: `List files and directories in a repository path. Use this to browse a repo before reading specific files.

Args:
  - project_id (string): Numeric ID or path
  - path (string): Directory inside the repo (default: '' = root)
  - ref (string, optional): Branch, tag or SHA (default: project default branch)
  - recursive (boolean): Recurse into subdirectories (default: false)
  - page (number): Page number (default: 1)
  - per_page (number): Results per page, 1-100 (default: 20)
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: Entries with name, type ('tree'=directory, 'blob'=file), and full path, plus pagination metadata.

Examples:
  - "What's in the root of mygroup/app?" -> project_id="mygroup/app"
  - "List everything under src/ recursively" -> path="src", recursive=true`,
      inputSchema: ListTreeSchema,
      annotations: READ_ONLY,
    },
    async (params: ListTreeInput) => {
      try {
        const result = await gitlabPaginatedRequest<GitLabTreeItem>(
          `projects/${encodeProjectId(params.project_id)}/repository/tree`,
          {
            path: params.path || undefined,
            ref: params.ref,
            recursive: params.recursive || undefined,
            page: params.page,
            per_page: params.per_page,
          }
        );

        const entries = result.items.map((e) => ({
          name: e.name,
          type: e.type,
          path: e.path,
        }));
        const meta = paginationMeta(result, params.page, params.per_page);
        const structured = { path: params.path, entries, ...meta };

        if (result.items.length === 0) {
          return buildResult(
            `No entries found at path '${params.path || "/"}'.`,
            structured
          );
        }
        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const body = result.items
          .map((e) => `- ${e.type === "tree" ? "📁" : "📄"} \`${e.path}\``)
          .join("\n");
        const footer = meta.has_more ? `\n\n_More available — page ${meta.next_page}._` : "";
        return buildResult(`# Tree: ${params.path || "/"}\n\n${body}${footer}`, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );

  // ---- gitlab_get_file -----------------------------------------------------
  server.registerTool(
    "gitlab_get_file",
    {
      title: "Get GitLab File Contents",
      description: `Read the decoded contents of a single file from a repository.

Args:
  - project_id (string): Numeric ID or path
  - file_path (string): Path to the file inside the repo, e.g. 'src/index.ts'
  - ref (string, optional): Branch, tag or SHA (default: project default branch)
  - response_format ('markdown'|'json'): Output format (default: markdown)

Returns: File metadata (file_path, size, ref, last_commit_id) and the decoded text content. Very large files may be truncated to fit the response limit.

Examples:
  - "Show package.json from mygroup/app" -> file_path="package.json"
  - "Read src/main.py on the develop branch" -> file_path="src/main.py", ref="develop"`,
      inputSchema: GetFileSchema,
      annotations: READ_ONLY,
    },
    async (params: GetFileInput) => {
      try {
        const { data } = await gitlabRequest<GitLabFile>(
          `projects/${encodeProjectId(params.project_id)}/repository/files/${encodeURIComponent(params.file_path)}`,
          "GET",
          { ref: params.ref }
        );

        const decoded =
          data.encoding === "base64"
            ? Buffer.from(data.content, "base64").toString("utf-8")
            : data.content;

        const structured = {
          file_path: data.file_path,
          size: data.size,
          ref: data.ref,
          last_commit_id: data.last_commit_id,
          content: decoded,
        };

        if (params.response_format === ResponseFormat.JSON) {
          return buildResult(JSON.stringify(structured, null, 2), structured);
        }
        const md = `# ${data.file_path}\n\n_${data.size} bytes · ref ${data.ref} · last commit ${data.last_commit_id?.slice(0, 8)}_\n\n\`\`\`\n${decoded}\n\`\`\``;
        return buildResult(md, structured);
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: handleApiError(error) }] };
      }
    }
  );
}
