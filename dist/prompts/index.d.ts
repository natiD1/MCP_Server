import type { Prompt } from '@modelcontextprotocol/sdk/types.js';
export declare const allPrompts: Prompt[];
type PromptArgs = Record<string, string | undefined>;
export declare function buildPrompt(name: string, args: PromptArgs): {
    description: string;
    messages: {
        role: "user";
        content: {
            type: "text";
            text: string;
        };
    }[];
};
export {};
