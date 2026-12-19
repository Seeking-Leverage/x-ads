import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { appendLog } from "../io.js";
import { redactText, sanitizePayload } from "../redact.js";
import {
  BUDGET_WRITE_TOOLS,
  LAUNCH_WRITE_ALLOWLIST,
  READ_ONLY_ENDPOINT,
  WRITE_ENDPOINT,
  isDeleteTool,
  isReadTool,
} from "./policy.js";
import { enforceSpendCeiling, SpendCeilingError } from "./limits.js";
import { parseToolResult } from "./mock.js";
import { httpTransport, type McpTransport } from "./transport.js";

export class McpPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpPolicyError";
  }
}

export type ConfirmFn = (prompt: string) => Promise<boolean>;

export type McpClientOptions = {
  root: string;
  slug: string;
  mode: "read" | "write";
  accessToken?: string;
  readOnlyToken?: string;
  transport?: McpTransport;
  confirm?: ConfirmFn;
  allowlist?: Set<string>;
  logPath?: string;
  dryRun?: boolean;
  skipConfirm?: boolean;
};

export type ToolCallResult = {
  tool: string;
  payload: Record<string, unknown>;
  result: unknown;
  dryRun: boolean;
};

function defaultConfirm(): ConfirmFn {
  return async (prompt: string) => {
    if (!stdin.isTTY) {
      throw new McpPolicyError("Refused: write confirmation requires an interactive terminal. Type go to continue.");
    }
    const rl = readline.createInterface({ input: stdin, output: stdout });
    try {
      const answer = await rl.question(prompt);
      return answer.trim() === "go";
    } finally {
      rl.close();
    }
  };
}

export class McpClient {
  readonly endpoint: string;
  private nextId = 1;
  private initialized = false;
  private readonly transport: McpTransport;
  private readonly token?: string;
  private readonly confirm: ConfirmFn;
  private readonly allowlist: Set<string>;

  constructor(private readonly options: McpClientOptions) {
    this.endpoint = options.mode === "read" ? READ_ONLY_ENDPOINT : WRITE_ENDPOINT;
    this.transport = options.transport ?? httpTransport(this.endpoint);
    this.token =
      options.mode === "read"
        ? options.readOnlyToken || options.accessToken
        : options.accessToken;
    this.confirm = options.confirm ?? defaultConfirm();
    this.allowlist = options.allowlist ?? (options.mode === "read" ? new Set() : LAUNCH_WRITE_ALLOWLIST);
  }

  private headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  private log(line: string): void {
    const safe = redactText(line);
    if (this.options.logPath) appendLog(this.options.logPath, safe);
  }

  private async rpc(method: string, params?: unknown): Promise<unknown> {
    const response = await this.transport.request(
      { jsonrpc: "2.0", id: this.nextId++, method, params },
      this.headers(),
    );
    if (response.error) {
      throw new Error(`MCP error ${response.error.code}: ${response.error.message}`);
    }
    return response.result;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await this.rpc("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "automated-x-ads-toolkit", version: "1.0.0" },
    });
    this.initialized = true;
  }

  assertCallable(tool: string): void {
    if (this.options.mode === "read" && !isReadTool(tool)) {
      throw new McpPolicyError(`Refused: ${tool} is not a read tool. Report commands use ${READ_ONLY_ENDPOINT}.`);
    }
    if (this.options.mode === "write" && !isReadTool(tool) && !this.allowlist.has(tool)) {
      throw new McpPolicyError(`Refused: ${tool} is not on the write allowlist for this command.`);
    }
  }

  enforceDraft(tool: string, payload: Record<string, unknown>): void {
    if (tool !== "create_campaign" && tool !== "create_line_item") return;
    const status = payload.entity_status;
    if (status !== "DRAFT") {
      throw new McpPolicyError(`Refused: ${tool} must set entity_status=DRAFT. Got ${String(status)}.`);
    }
  }

  async call(tool: string, payload: Record<string, unknown> = {}): Promise<ToolCallResult> {
    this.assertCallable(tool);
    this.enforceDraft(tool, payload);

    const isWrite = !isReadTool(tool);
    if (isWrite && BUDGET_WRITE_TOOLS.has(tool)) {
      enforceSpendCeiling(this.options.root, this.options.slug, tool, payload);
    } else if (isWrite) {
      // Still require limits.yaml for any write so a missing ceiling cannot be bypassed.
      enforceSpendCeiling(this.options.root, this.options.slug, tool, payload);
    }

    if (isWrite) {
      const deleting = isDeleteTool(tool);
      const preview = [
        `Write tool: ${tool}`,
        "Sanitized payload:",
        sanitizePayload(payload),
        deleting
          ? 'Delete is permanent. Type "go" to continue:'
          : 'Type "go" to execute this single write:',
      ].join("\n");
      this.log(`${new Date().toISOString()} PREVIEW ${tool} ${sanitizePayload(payload)}`);
      if (this.options.dryRun) {
        return { tool, payload, result: { dry_run: true }, dryRun: true };
      }
      if (!this.options.skipConfirm) {
        const ok = await this.confirm(`${preview}\n`);
        if (!ok) {
          throw new McpPolicyError(`Refused: ${tool} was not confirmed with "go".`);
        }
        if (deleting) {
          const confirmedAgain = await this.confirm(
            `Second confirmation required for ${tool}. Type "go" again to delete:\n`,
          );
          if (!confirmedAgain) {
            throw new McpPolicyError(`Refused: ${tool} was not double-confirmed with "go".`);
          }
        }
      }
    }

    if (this.options.dryRun) {
      return { tool, payload, result: { dry_run: true }, dryRun: true };
    }

    await this.initialize();
    const raw = await this.rpc("tools/call", { name: tool, arguments: payload });
    const result = parseToolResult(raw);
    this.log(`${new Date().toISOString()} CALL ${tool} ok`);
    return { tool, payload, result, dryRun: false };
  }
}

export { SpendCeilingError };
