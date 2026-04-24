import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const allTools: Tool[];
type Args = Record<string, unknown>;
export declare function dispatchTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
