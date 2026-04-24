import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const smartTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleSmartTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
