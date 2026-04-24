import { logger } from '../utils/logger.js';
export const webTools = [
    {
        name: 'web_search',
        description: 'Search the internet using DuckDuckGo. Returns titles, URLs, and snippets. ' +
            'Use this to find current information, documentation, news, or anything online.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'What to search for' },
                max_results: { type: 'number', description: 'Results to return (default 6, max 10)', default: 6 },
            },
            required: ['query'],
        },
    },
    {
        name: 'web_fetch',
        description: 'Fetch a webpage and extract its readable text (strips HTML, scripts, ads). ' +
            'Use this to read articles, documentation, GitHub READMEs, or any web page content.',
        inputSchema: {
            type: 'object',
            properties: {
                url: { type: 'string', description: 'URL to fetch' },
                extract_links: { type: 'boolean', description: 'Also list hyperlinks found on the page', default: false },
                max_chars: { type: 'number', description: 'Max characters of text to return (default 8000)', default: 8000 },
            },
            required: ['url'],
        },
    },
];
const t = (s) => [{ type: 'text', text: s }];
const e = (s) => ({ content: t(`Error: ${s}`), isError: true });
export async function handleWebTool(name, args) {
    try {
        if (name === 'web_search')
            return await webSearchTool(args);
        if (name === 'web_fetch')
            return await webFetchTool(args);
        return e(`Unknown web tool: ${name}`);
    }
    catch (err) {
        logger.error(`Web tool error [${name}]:`, err);
        return e(err instanceof Error ? err.message : String(err));
    }
}
async function webSearchTool(args) {
    const query = String(args.query);
    const maxResults = Math.min(args.max_results ?? 6, 10);
    logger.info(`web_search: "${query}"`);
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(12000),
    });
    if (!res.ok)
        return e(`DuckDuckGo returned HTTP ${res.status}`);
    const html = await res.text();
    const results = parseDDGResults(html, maxResults);
    if (results.length === 0) {
        return { content: t(`No results found for: "${query}"\n\nTry rephrasing or using web_fetch on a known URL.`) };
    }
    const lines = [
        `Search: "${query}"  —  ${results.length} result(s)\n`,
        ...results.map((r, i) => `${i + 1}. ${r.title}\n   🔗 ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`),
    ];
    return { content: t(lines.join('\n\n')) };
}
function parseDDGResults(html, max) {
    const results = [];
    // DuckDuckGo HTML: result links have class="result__a"
    // Snippets have class="result__snippet"
    const titleRe = /class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRe = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    const links = [];
    const snippets = [];
    let m;
    while ((m = titleRe.exec(html)) !== null && links.length < max) {
        let rawUrl = decodeHtmlEntities(m[1]);
        // Unwrap DuckDuckGo redirect: //duckduckgo.com/l/?uddg=ENCODED
        if (rawUrl.startsWith('//'))
            rawUrl = 'https:' + rawUrl;
        try {
            const u = new URL(rawUrl);
            const uddg = u.searchParams.get('uddg');
            if (uddg)
                rawUrl = decodeURIComponent(uddg);
        }
        catch { /* keep as-is */ }
        links.push({ url: rawUrl, title: stripHtml(m[2]).trim() });
    }
    while ((m = snippetRe.exec(html)) !== null && snippets.length < max) {
        snippets.push(stripHtml(m[1]).trim());
    }
    for (let i = 0; i < Math.min(links.length, max); i++) {
        if (!links[i].url || links[i].url.includes('duckduckgo.com'))
            continue;
        results.push({ ...links[i], snippet: snippets[i] ?? '' });
    }
    return results;
}
// ─── web_fetch ────────────────────────────────────────────────────────────────
async function webFetchTool(args) {
    const url = String(args.url);
    const extractLinks = Boolean(args.extract_links ?? false);
    const maxChars = args.max_chars ?? 8000;
    logger.info(`web_fetch: ${url}`);
    const res = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,text/plain',
        },
        signal: AbortSignal.timeout(15000),
        redirect: 'follow',
    });
    if (!res.ok)
        return e(`HTTP ${res.status} ${res.statusText} for ${url}`);
    const ct = res.headers.get('content-type') ?? '';
    const finalUrl = res.url;
    let bodyText;
    if (ct.includes('application/json')) {
        const json = await res.json();
        bodyText = JSON.stringify(json, null, 2);
    }
    else if (ct.includes('text/plain')) {
        bodyText = await res.text();
    }
    else {
        // HTML → readable text
        const html = await res.text();
        bodyText = htmlToText(html);
        if (extractLinks) {
            const links = extractHtmlLinks(html, url);
            const linkSection = links.length
                ? `\n\n--- Links (${links.length}) ---\n${links.slice(0, 30).map(l => `• ${l.text}: ${l.href}`).join('\n')}`
                : '';
            bodyText = bodyText.slice(0, maxChars) + linkSection;
            return { content: t(`URL: ${finalUrl}\n\n${bodyText}`) };
        }
    }
    const truncated = bodyText.length > maxChars;
    const out = bodyText.slice(0, maxChars) + (truncated ? `\n\n[Truncated — ${bodyText.length} total chars]` : '');
    return { content: t(`URL: ${finalUrl}\n\n${out}`) };
}
// ─── HTML helpers ──────────────────────────────────────────────────────────────
function htmlToText(html) {
    return html
        // Remove non-visible sections entirely
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<head[\s\S]*?<\/head>/gi, '')
        .replace(/<nav[\s\S]*?<\/nav>/gi, '')
        .replace(/<footer[\s\S]*?<\/footer>/gi, '')
        .replace(/<header[\s\S]*?<\/header>/gi, '')
        .replace(/<aside[\s\S]*?<\/aside>/gi, '')
        // Block elements → newline
        .replace(/<(p|div|h[1-6]|li|tr|br|blockquote|pre)[^>]*>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|pre)>/gi, '\n')
        // Strip remaining tags
        .replace(/<[^>]+>/g, '')
        // Decode common HTML entities
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        // Collapse whitespace
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
function stripHtml(html) {
    return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}
function decodeHtmlEntities(s) {
    return s
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}
function extractHtmlLinks(html, baseUrl) {
    const links = [];
    const re = /<a[^>]+href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    const base = (() => { try {
        return new URL(baseUrl);
    }
    catch {
        return null;
    } })();
    while ((m = re.exec(html)) !== null && links.length < 50) {
        let href = decodeHtmlEntities(m[1]);
        const text = stripHtml(m[2]).slice(0, 80).trim();
        if (!text || href.startsWith('javascript:') || href.startsWith('mailto:'))
            continue;
        // Make relative URLs absolute
        if (href.startsWith('/') && base)
            href = `${base.origin}${href}`;
        else if (!href.startsWith('http'))
            continue;
        links.push({ href, text });
    }
    return links;
}
//# sourceMappingURL=web.js.map