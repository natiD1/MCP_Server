import type { Resource } from '@modelcontextprotocol/sdk/types.js';
export declare function getStaticResources(): Resource[];
export declare function getResourceTemplates(): {
    uriTemplate: string;
    name: string;
    description: string;
    mimeType: string;
}[];
export declare function readResource(uri: string): Promise<{
    contents: {
        uri: string;
        mimeType: string;
        text: string;
    }[];
} | {
    contents: {
        uri: string;
        mimeType: string;
        blob: string;
    }[];
}>;
