export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: unknown;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export type McpTransport = {
  endpoint: string;
  request: (body: JsonRpcRequest, headers: Record<string, string>) => Promise<JsonRpcResponse>;
};

function extractJson(text: string): string {
  if (text.startsWith("event:") || text.includes("\ndata:") || text.startsWith("data:")) {
    return text
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
  }
  return text;
}

export function httpTransport(endpoint: string, fetchImpl: typeof fetch = fetch): McpTransport {
  return {
    endpoint,
    async request(body, headers) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      const jsonText = extractJson(text);
      if (!response.ok) {
        throw new Error(`MCP HTTP ${response.status}: ${jsonText.slice(0, 300)}`);
      }
      return JSON.parse(jsonText) as JsonRpcResponse;
    },
  };
}
