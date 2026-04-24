import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const webTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleWebTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
