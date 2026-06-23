/**
 * TypeScript interfaces for GitLab API resources used by this server.
 * Only the fields this server reads are modeled.
 */

export interface GitLabNamespace {
  id: number;
  name: string;
  path: string;
  kind: string;
  full_path: string;
}

export interface GitLabProject {
  id: number;
  name: string;
  path: string;
  path_with_namespace: string;
  description: string | null;
  default_branch: string | null;
  visibility: string;
  web_url: string;
  ssh_url_to_repo?: string;
  http_url_to_repo?: string;
  star_count: number;
  forks_count: number;
  last_activity_at: string;
  archived: boolean;
  namespace?: GitLabNamespace;
}

export interface GitLabBranchCommit {
  id: string;
  short_id: string;
  title: string;
  author_name: string;
  authored_date: string;
}

export interface GitLabBranch {
  name: string;
  merged: boolean;
  protected: boolean;
  default: boolean;
  web_url?: string;
  commit: GitLabBranchCommit;
}

export interface GitLabCommit {
  id: string;
  short_id: string;
  title: string;
  message: string;
  author_name: string;
  author_email: string;
  authored_date: string;
  committer_name: string;
  committed_date: string;
  web_url?: string;
  stats?: {
    additions: number;
    deletions: number;
    total: number;
  };
}

export interface GitLabTreeItem {
  id: string;
  name: string;
  type: "tree" | "blob";
  path: string;
  mode: string;
}

export interface GitLabFile {
  file_name: string;
  file_path: string;
  size: number;
  encoding: string;
  content: string;
  content_sha256: string;
  ref: string;
  blob_id: string;
  last_commit_id: string;
}

/** Generic structure describing one page of paginated results. */
export interface PaginatedResult<T> {
  items: T[];
  total: number | null;
  nextPage: number | null;
}
