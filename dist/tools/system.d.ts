import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const systemTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleSystemTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
