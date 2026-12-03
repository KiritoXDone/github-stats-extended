import {
  AccountNotFoundError,
  GitHubAuthRequiredError,
  GitHubCollectDeadlineError,
  GitHubRateLimitError,
  OrganizationNotSupportedError,
  collect,
  withGithubToken,
} from "../../vendor/ghfind/collector/github.ts";
import { score } from "../../vendor/ghfind/scoring/src/score.ts";

const failureCodes = new Map([
  [AccountNotFoundError, "account_not_found"],
  [OrganizationNotSupportedError, "organization_not_supported"],
  [GitHubAuthRequiredError, "github_auth_failed"],
  [GitHubCollectDeadlineError, "collection_timed_out"],
  [GitHubRateLimitError, "github_rate_limited"],
]);

/**
 * Collect the full score inputs with a token dedicated to GHFind.
 * @param {string} username GitHub login.
 * @param {string} token GitHub API credential.
 * @returns {Promise<object>} Collection result with data, coverage, and a stable error code.
 */
export async function collectGhfind(username, token) {
  if (!token?.trim() || !/^[\w-]{1,39}$/u.test(username ?? "")) {
    return {
      status: "not_configured",
      data: null,
      meta: null,
      error: "github_config_missing",
    };
  }

  try {
    const { collection, metrics } = await withGithubToken(token.trim(), () =>
      collect(username, { full: true, deadlineMs: 150_000 }),
    );
    if (collection.coverage !== "complete_public") {
      return {
        status: "partial",
        data: null,
        meta: collection,
        error: "incomplete_collection",
      };
    }
    return {
      status: "complete",
      data: { metrics, scoring: score(metrics) },
      meta: collection,
      error: null,
    };
  } catch (error) {
    return {
      status: "error",
      data: null,
      meta: null,
      error: failureCodes.get(error?.constructor) ?? "github_data_unavailable",
    };
  }
}
