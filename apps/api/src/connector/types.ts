import type { z } from "zod";
import type { AiToolContext } from "../ai/types.js";

export type ConnectorContext = AiToolContext & {
  /**
   * Call one of the shop's own admin routes as the connected admin, so a change
   * made in chat follows the same rules as one made in the admin.
   */
  api: <T = Record<string, unknown>>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options?: { query?: Record<string, unknown>; body?: unknown },
  ) => Promise<T>;
};

export type ConnectorOutput = {
  data: unknown;
  /** Changes only: one line for the admin's record of what was done. */
  summary?: string;
  /** Changes only: the touched values as they were. */
  before?: unknown;
};

export type ConnectorTool<TInput = unknown> = {
  name: string;
  title: string;
  description: string;
  /** "change" needs a full-access connection and is written to the record. */
  type: "read" | "change";
  schema: z.ZodType<TInput, z.ZodTypeDef, unknown>;
  handler: (input: TInput, ctx: ConnectorContext) => Promise<ConnectorOutput>;
};

export function connectorTool<TInput>(tool: ConnectorTool<TInput>): ConnectorTool {
  return tool as unknown as ConnectorTool;
}
