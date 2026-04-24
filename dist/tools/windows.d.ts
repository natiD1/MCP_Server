import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const windowsTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleWindowsTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
