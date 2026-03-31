import { z } from "zod";

// --- Zod Schema ---

export const DagsterParams = z.object({
  action: z.enum(["runs", "run", "logs", "graphql", "help"]),
  id: z.string().optional(),
  job: z.string().optional(),
  status: z.string().optional(),
  limit: z.number().optional(),
  query: z.string().optional(),
  variables: z.record(z.unknown()).optional(),
});

export type DagsterParamsType = z.infer<typeof DagsterParams>;

// --- Config ---

export function getConfig() {
  return {
    graphqlUrl: process.env.DAGSTER_GRAPHQL_URL || "http://localhost:3000/graphql",
    cfClientId: process.env.CF_ACCESS_CLIENT_ID,
    cfClientSecret: process.env.CF_ACCESS_CLIENT_SECRET,
  };
}

// --- GraphQL Client ---

export async function graphql(
  query: string,
  variables?: Record<string, unknown>
): Promise<unknown> {
  const config = getConfig();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (config.cfClientId && config.cfClientSecret) {
    headers["CF-Access-Client-Id"] = config.cfClientId;
    headers["CF-Access-Client-Secret"] = config.cfClientSecret;
  }

  const response = await fetch(config.graphqlUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
  }

  const json = (await response.json()) as {
    data?: unknown;
    errors?: Array<{ message: string }>;
  };

  if (json.errors) {
    throw new Error(json.errors.map((e) => e.message).join("\n"));
  }

  return json.data;
}

// --- Formatting Helpers ---

function formatEpoch(epoch: number | null): string {
  if (!epoch) return "—";
  return new Date(epoch * 1000).toISOString().replace("T", " ").slice(0, 16);
}

function formatDuration(startEpoch: number | null, endEpoch: number | null): string {
  if (!startEpoch || !endEpoch) return "—";
  const seconds = Math.round(endEpoch - startEpoch);
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (minutes > 60) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}h ${mins}m`;
  }
  return `${minutes}m ${secs}s`;
}

function formatLogTimestamp(msEpochStr: string): string {
  return new Date(parseInt(msEpochStr, 10)).toISOString().replace("T", " ").slice(11, 19);
}

// --- GraphQL Queries ---

const RUNS_QUERY = `
  query($filter: RunsFilter, $limit: Int) {
    runsOrError(filter: $filter, limit: $limit) {
      __typename
      ... on Runs {
        results {
          runId
          jobName
          status
          startTime
          endTime
          tags { key value }
        }
      }
      ... on PythonError { message }
    }
  }
`;

const RUN_QUERY = `
  query($runId: ID!) {
    runOrError(runId: $runId) {
      __typename
      ... on Run {
        runId
        jobName
        status
        startTime
        endTime
        creationTime
        rootRunId
        parentRunId
        tags { key value }
      }
      ... on RunNotFoundError { message }
      ... on PythonError { message }
    }
  }
`;

const LOGS_QUERY = `
  query($runId: ID!, $limit: Int, $afterCursor: String) {
    logsForRun(runId: $runId, limit: $limit, afterCursor: $afterCursor) {
      __typename
      ... on EventConnection {
        events {
          __typename
          ... on MessageEvent {
            message
            timestamp
            level
            stepKey
            eventType
          }
        }
        cursor
        hasMore
      }
      ... on PythonError { message stack }
      ... on RunNotFoundError { message }
    }
  }
`;

// --- Action Handlers ---

async function handleRuns(
  job?: string,
  status?: string,
  limit?: number
): Promise<string> {
  const filter: Record<string, unknown> = {};
  if (job) filter.pipelineName = job;
  if (status) filter.statuses = [status];

  const variables: Record<string, unknown> = {
    limit: limit || 10,
  };
  if (Object.keys(filter).length > 0) {
    variables.filter = filter;
  }

  const data = (await graphql(RUNS_QUERY, variables)) as {
    runsOrError:
      | { __typename: "Runs"; results: Array<Record<string, unknown>> }
      | { __typename: "PythonError"; message: string };
  };

  if (data.runsOrError.__typename === "PythonError") {
    throw new Error(data.runsOrError.message);
  }

  const runs = data.runsOrError.results;
  if (runs.length === 0) return "No runs found.";

  return runs
    .map((run) => {
      const id = (run.runId as string).slice(0, 8);
      const tags = run.tags as Array<{ key: string; value: string }>;
      const partition = tags.find((t) => t.key === "dagster/partition")?.value;
      const tenant = tags.find((t) => t.key === "tenant_slug")?.value;
      const suffix = [partition && `partition=${partition}`, tenant && `tenant=${tenant}`]
        .filter(Boolean)
        .join(", ");

      return `- [${id}] ${run.jobName} — ${run.status} (${formatDuration(run.startTime as number, run.endTime as number)}) — ${formatEpoch(run.startTime as number)}${suffix ? ` — ${suffix}` : ""}`;
    })
    .join("\n");
}

async function handleRun(id: string): Promise<string> {
  const data = (await graphql(RUN_QUERY, { runId: id })) as {
    runOrError:
      | {
          __typename: "Run";
          runId: string;
          jobName: string;
          status: string;
          startTime: number | null;
          endTime: number | null;
          creationTime: number;
          rootRunId: string | null;
          parentRunId: string | null;
          tags: Array<{ key: string; value: string }>;
        }
      | { __typename: "RunNotFoundError"; message: string }
      | { __typename: "PythonError"; message: string };
  };

  const result = data.runOrError;

  if (result.__typename === "RunNotFoundError") {
    return `Run not found: ${id}`;
  }
  if (result.__typename === "PythonError") {
    throw new Error(result.message);
  }

  const lines = [
    `Run: ${result.runId}`,
    `Job: ${result.jobName}`,
    `Status: ${result.status}`,
    `Created: ${formatEpoch(result.creationTime)}`,
    `Started: ${formatEpoch(result.startTime)}`,
    `Ended: ${formatEpoch(result.endTime)}`,
    `Duration: ${formatDuration(result.startTime, result.endTime)}`,
  ];

  if (result.rootRunId && result.rootRunId !== result.runId) {
    lines.push(`Root Run: ${result.rootRunId}`);
  }
  if (result.parentRunId) {
    lines.push(`Parent Run: ${result.parentRunId}`);
  }

  if (result.tags.length > 0) {
    lines.push("", "Tags:");
    for (const tag of result.tags) {
      lines.push(`  ${tag.key}: ${tag.value}`);
    }
  }

  return lines.join("\n");
}

async function handleLogs(id: string, limit?: number): Promise<string> {
  const maxEvents = limit || 50;
  const allEvents: Array<{
    message: string;
    timestamp: string;
    level: string;
    stepKey: string | null;
    eventType: string;
  }> = [];

  let cursor: string | undefined;
  let hasMore = true;

  while (hasMore && allEvents.length < 5000) {
    const variables: Record<string, unknown> = {
      runId: id,
      limit: 500,
    };
    if (cursor) variables.afterCursor = cursor;

    const data = (await graphql(LOGS_QUERY, variables)) as {
      logsForRun:
        | {
            __typename: "EventConnection";
            events: Array<{
              message: string;
              timestamp: string;
              level: string;
              stepKey: string | null;
              eventType: string;
            }>;
            cursor: string;
            hasMore: boolean;
          }
        | { __typename: "PythonError"; message: string; stack: string[] }
        | { __typename: "RunNotFoundError"; message: string };
    };

    const result = data.logsForRun;

    if (result.__typename === "RunNotFoundError") {
      return `Run not found: ${id}`;
    }
    if (result.__typename === "PythonError") {
      throw new Error(result.message);
    }

    allEvents.push(...result.events);
    cursor = result.cursor;
    hasMore = result.hasMore;
  }

  const filtered = allEvents.filter((e) => e.level !== "DEBUG");
  const display = filtered.slice(-maxEvents);

  if (display.length === 0) {
    return "No log events found (excluding DEBUG level).";
  }

  return display
    .map((e) => {
      const time = formatLogTimestamp(e.timestamp);
      const level = e.level.padEnd(5);
      const step = e.stepKey || "";
      return `[${time}] ${level} ${e.eventType} ${step} — ${e.message}`.trimEnd();
    })
    .join("\n");
}

async function handleGraphql(
  query: string,
  variables?: Record<string, unknown>
): Promise<string> {
  const data = await graphql(query, variables);
  return JSON.stringify(data, null, 2);
}

function handleHelp(): string {
  return `# Dagster MCP

## Actions

**runs** - List recent runs
  {"action": "runs"}                              → last 10 runs
  {"action": "runs", "status": "FAILURE"}         → failed runs
  {"action": "runs", "job": "tenant_pipeline"}    → runs for a specific job
  {"action": "runs", "limit": 5}                  → limit results

**run** - Run details
  {"action": "run", "id": "<run-id>"}             → full run details with tags

**logs** - Run event logs
  {"action": "logs", "id": "<run-id>"}            → event logs (non-DEBUG)
  {"action": "logs", "id": "<run-id>", "limit": 100}

**graphql** - Raw GraphQL
  {"action": "graphql", "query": "{ version }"}
  {"action": "graphql", "query": "query($id: ID!) { runOrError(runId: $id) { __typename } }", "variables": {"id": "abc"}}

## Statuses
QUEUED, NOT_STARTED, MANAGED, STARTING, STARTED, SUCCESS, FAILURE, CANCELING, CANCELED

## Environment Variables
DAGSTER_GRAPHQL_URL — Dagster GraphQL endpoint (default: http://localhost:3000/graphql)
CF_ACCESS_CLIENT_ID — Cloudflare Access Client ID (optional)
CF_ACCESS_CLIENT_SECRET — Cloudflare Access Client Secret (optional)`;
}

// --- Tool Description ---

export function buildToolDescription(): string {
  return `Dagster runs & debugging. Actions: runs, run, logs, graphql, help

{"action": "runs"} -> recent runs
{"action": "runs", "status": "FAILURE"} -> failed runs
{"action": "run", "id": "abc123"} -> run details
{"action": "logs", "id": "abc123"} -> run logs
{"action": "graphql", "query": "{ version }"} -> raw GraphQL
{"action": "help"} -> full documentation`;
}

// --- Dispatcher ---

export async function dispatchAction(params: DagsterParamsType): Promise<string> {
  switch (params.action) {
    case "runs":
      return await handleRuns(params.job, params.status, params.limit);

    case "run":
      if (!params.id) throw new Error("id is required for run action");
      return await handleRun(params.id);

    case "logs":
      if (!params.id) throw new Error("id is required for logs action");
      return await handleLogs(params.id, params.limit);

    case "graphql":
      if (!params.query) throw new Error("query is required for graphql action");
      return await handleGraphql(params.query, params.variables);

    case "help":
      return handleHelp();

    default:
      throw new Error(`Unknown action: ${params.action}`);
  }
}
