import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export declare const filesystemTools: Tool[];
type Args = Record<string, unknown>;
export declare function handleFilesystemTool(name: string, args: Args): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
export {};
