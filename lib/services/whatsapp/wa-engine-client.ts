import "server-only";
import { env } from "@/lib/env";
import {
  MCP_PROTOCOL_VERSION,
  McpProtocolError,
  parseRpcResponse,
  parseToolResult,
  type JsonRpcRequest,
  type ToolCallOutcome,
} from "./wa-engine-protocol";

/**
 * Minimal MCP client for the WA Engine server (Streamable HTTP transport): the same
 * endpoint and AppToken Claude uses as a connector, called directly from the app.
 * One session is kept per process and re-initialised when the server forgets it.
 */

const TIMEOUT_MS = 15_000;

let nextId = 1;
let sessionPromise: Promise<string | null> | null = null;

function config() {
  if (!env.WA_ENGINE_MCP_URL) throw new McpProtocolError("WA_ENGINE_MCP_URL is not set", false);
  return { url: env.WA_ENGINE_MCP_URL, token: env.WA_ENGINE_TOKEN };
}

async function post(body: JsonRpcRequest, sessionId: string | null, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const { url, token } = config();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  try {
    return await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new McpProtocolError(`WA Engine unreachable: ${(error as Error).message}`, true);
  }
}

async function request(method: string, params: Record<string, unknown>, sessionId: string | null, timeoutMs?: number) {
  const id = nextId++;
  const res = await post({ jsonrpc: "2.0", id, method, params }, sessionId, timeoutMs);

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    // 401/403 = bad token; 404 with a session = session expired (handled by caller).
    throw Object.assign(
      new McpProtocolError(`WA Engine HTTP ${res.status}${detail ? `: ${detail}` : ""}`, res.status >= 500 || res.status === 429),
      { status: res.status },
    );
  }

  const rpc = parseRpcResponse(res.headers.get("content-type"), await res.text(), id);
  if (rpc.error) throw new McpProtocolError(`WA Engine ${method} error: ${rpc.error.message}`, false);
  return { result: rpc.result, sessionId: res.headers.get("mcp-session-id") ?? sessionId };
}

async function initialize(): Promise<string | null> {
  const { sessionId } = await request(
    "initialize",
    {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "racer-academy", version: "1.0.0" },
    },
    null,
  );
  // Notification: no id, no response body expected.
  await post({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId).catch(() => undefined);
  return sessionId;
}

function session(): Promise<string | null> {
  if (!sessionPromise) {
    sessionPromise = initialize().catch((error) => {
      sessionPromise = null;
      throw error;
    });
  }
  return sessionPromise;
}

/** Calls one WA Engine tool. Retries once with a fresh session if the old one expired. */
export async function callWaEngineTool(
  name: string,
  args: Record<string, unknown>,
  opts: { timeoutMs?: number } = {},
): Promise<ToolCallOutcome> {
  for (let attempt = 0; ; attempt++) {
    const sessionId = await session();
    try {
      const { result } = await request("tools/call", { name, arguments: args }, sessionId, opts.timeoutMs);
      return parseToolResult(result);
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (attempt === 0 && sessionId && (status === 404 || status === 400)) {
        sessionPromise = null; // session gone: initialise again and retry once
        continue;
      }
      throw error;
    }
  }
}
