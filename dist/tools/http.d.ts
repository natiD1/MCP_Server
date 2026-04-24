import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const httpTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleHttpTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
} | {
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
}>;
export {};
