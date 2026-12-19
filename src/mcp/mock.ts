import type { JsonRpcRequest, JsonRpcResponse, McpTransport } from "./transport.js";

export type MockCall = {
  endpoint: string;
  method: string;
  tool?: string;
  arguments?: Record<string, unknown>;
};

export function createMockTransport(options?: {
  endpoint?: string;
  handlers?: Record<string, (args: Record<string, unknown>) => unknown>;
}): McpTransport & { calls: MockCall[] } {
  const calls: MockCall[] = [];
  const endpoint = options?.endpoint ?? "mock://ads";
  let nextId = 1;
  const handlers = options?.handlers ?? {};

  return {
    endpoint,
    calls,
    async request(body: JsonRpcRequest): Promise<JsonRpcResponse> {
      const params = (body.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
      calls.push({
        endpoint,
        method: body.method,
        tool: params.name,
        arguments: params.arguments,
      });
      if (body.method === "initialize") {
        return { jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2024-11-05", capabilities: {} } };
      }
      if (body.method === "tools/list") {
        return { jsonrpc: "2.0", id: body.id, result: { tools: [] } };
      }
      if (body.method === "tools/call") {
        const name = params.name ?? "";
        const args = params.arguments ?? {};
        if (handlers[name]) {
          return {
            jsonrpc: "2.0",
            id: body.id,
            result: { content: [{ type: "text", text: JSON.stringify(handlers[name](args)) }] },
          };
        }
        const generatedId = `mock_${name}_${nextId++}`;
        return {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({ data: { id: generatedId, entity_status: args.entity_status ?? "DRAFT" } }),
              },
            ],
          },
        };
      }
      return { jsonrpc: "2.0", id: body.id, result: {} };
    },
  };
}

export function parseToolResult(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  const content = (result as { content?: Array<{ text?: string }> }).content;
  const text = content?.[0]?.text;
  if (!text) return result;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
