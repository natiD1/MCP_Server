import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const databaseTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleDatabaseTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
