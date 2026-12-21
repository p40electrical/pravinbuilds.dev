export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** Canonical REST origin used in the OpenAPI servers array. */
  API_URL?: string;
  /** Comma-separated list of browser origins allowed to call the API. */
  ALLOWED_ORIGINS?: string;
  /** Optional Workers rate limiting binding. Absent in local tests and previews. */
  MCP_RATE_LIMITER?: RateLimitBinding;
}
