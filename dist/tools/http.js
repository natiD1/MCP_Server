import { logger } from '../utils/logger.js';
export const httpTools = [
    {
        name: 'http_request',
        description: 'Make an HTTP request (GET, POST, PUT, PATCH, DELETE). Returns status, headers, and body.',
        inputSchema: {
            type: 'object',
            properties: {
                url: {
                    type: 'string',
                    description: 'Full URL to request',
                },
                method: {
                    type: 'string',
                    enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'],
                    default: 'GET',
                    description: 'HTTP method',
                },
                headers: {
                    type: 'object',
                    description: 'Request headers as key-value pairs',
                    additionalProperties: { type: 'string' },
                },
                body: {
                    type: 'string',
                    description: 'Request body (for POST/PUT/PATCH). JSON strings are automatically detected.',
                },
                timeout_ms: {
                    type: 'number',
                    description: 'Request timeout in milliseconds (default 10000)',
                    default: 10000,
                },
                follow_redirects: {
                    type: 'boolean',
                    description: 'Follow HTTP redirects (default true)',
                    default: true,
                },
                include_headers: {
                    type: 'boolean',
                    description: 'Include response headers in output (default false)',
                    default: false,
                },
                max_body_kb: {
                    type: 'number',
                    description: 'Maximum response body size in KB (default 512)',
                    default: 512,
                },
            },
            required: ['url'],
        },
    },
];
function text(s) {
    return [{ type: 'text', text: s }];
}
export async function handleHttpTool(name, args) {
    if (name !== 'http_request') {
        return { content: text(`Unknown HTTP tool: ${name}`), isError: true };
    }
    try {
        return await httpRequestTool(args);
    }
    catch (e) {
        logger.error('HTTP tool error:', e);
        return { content: text(`Error: ${e instanceof Error ? e.message : String(e)}`), isError: true };
    }
}
async function httpRequestTool(args) {
    const url = String(args.url);
    const method = String(args.method ?? 'GET').toUpperCase();
    const headers = args.headers ?? {};
    const body = args.body;
    const timeoutMs = args.timeout_ms ?? 10000;
    const includeHeaders = Boolean(args.include_headers ?? false);
    const maxBodyKb = args.max_body_kb ?? 512;
    // Auto-detect JSON body
    if (body && !headers['Content-Type'] && !headers['content-type']) {
        try {
            JSON.parse(body);
            headers['Content-Type'] = 'application/json';
        }
        catch { /* not JSON */ }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, {
        method,
        headers,
        body: method !== 'GET' && method !== 'HEAD' ? body : undefined,
        signal: controller.signal,
        redirect: args.follow_redirects === false ? 'manual' : 'follow',
    });
    clearTimeout(timer);
    // Read body with size limit
    const maxBytes = maxBodyKb * 1024;
    const reader = response.body?.getReader();
    const chunks = [];
    let totalBytes = 0;
    let truncated = false;
    if (reader) {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            totalBytes += value.length;
            if (totalBytes > maxBytes) {
                truncated = true;
                chunks.push(value.slice(0, value.length - (totalBytes - maxBytes)));
                break;
            }
            chunks.push(value);
        }
    }
    const rawBody = Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf-8');
    // Pretty-print JSON if possible
    let bodyText = rawBody;
    const ct = response.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
        try {
            bodyText = JSON.stringify(JSON.parse(rawBody), null, 2);
        }
        catch { /* keep raw */ }
    }
    const lines = [
        `HTTP ${response.status} ${response.statusText}`,
        `URL: ${response.url}`,
    ];
    if (includeHeaders) {
        lines.push('\n--- Response Headers ---');
        response.headers.forEach((v, k) => lines.push(`${k}: ${v}`));
    }
    lines.push('\n--- Response Body ---');
    lines.push(bodyText);
    if (truncated)
        lines.push(`\n[Body truncated at ${maxBodyKb} KB]`);
    return { content: text(lines.join('\n')) };
}
//# sourceMappingURL=http.js.map