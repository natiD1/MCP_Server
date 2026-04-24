#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ListResourceTemplatesRequestSchema, ReadResourceRequestSchema, ListPromptsRequestSchema, GetPromptRequestSchema, CreateMessageRequestSchema, ErrorCode, McpError, } from '@modelcontextprotocol/sdk/types.js';
import { allTools, dispatchTool } from './tools/index.js';
import { getStaticResources, getResourceTemplates, readResource } from './resources/index.js';
import { allPrompts, buildPrompt } from './prompts/index.js';
import { logger } from './utils/logger.js';
// ─── Server setup ─────────────────────────────────────────────────────────────
const server = new Server({
    name: 'advanced-mcp-server',
    version: '1.0.0',
}, {
    capabilities: {
        tools: {},
        resources: { subscribe: false, listChanged: true },
        prompts: { listChanged: false },
        logging: {},
    },
});
// ─── Tool handlers ────────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug(`ListTools → ${allTools.length} tools`);
    return { tools: allTools };
});
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    logger.info(`Tool call: ${name}`, args);
    const result = await dispatchTool(name, args);
    return result;
});
// ─── Resource handlers ────────────────────────────────────────────────────────
server.setRequestHandler(ListResourcesRequestSchema, async () => {
    const resources = getStaticResources();
    logger.debug(`ListResources → ${resources.length} resources`);
    return { resources };
});
server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => {
    const resourceTemplates = getResourceTemplates();
    logger.debug(`ListResourceTemplates → ${resourceTemplates.length} templates`);
    return { resourceTemplates };
});
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;
    logger.info(`ReadResource: ${uri}`);
    return readResource(uri);
});
// ─── Prompt handlers ───────────────────────────────────────────────────────────
server.setRequestHandler(ListPromptsRequestSchema, async () => {
    logger.debug(`ListPrompts → ${allPrompts.length} prompts`);
    return { prompts: allPrompts };
});
server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    logger.info(`GetPrompt: ${name}`, args);
    try {
        const prompt = allPrompts.find(p => p.name === name);
        if (!prompt) {
            throw new McpError(ErrorCode.InvalidRequest, `Unknown prompt: ${name}`);
        }
        // Validate required arguments
        const missing = (prompt.arguments ?? [])
            .filter(a => a.required && !args[a.name])
            .map(a => a.name);
        if (missing.length > 0) {
            throw new McpError(ErrorCode.InvalidParams, `Missing required arguments: ${missing.join(', ')}`);
        }
        return buildPrompt(name, args);
    }
    catch (e) {
        if (e instanceof McpError)
            throw e;
        throw new McpError(ErrorCode.InternalError, `Prompt error: ${e instanceof Error ? e.message : String(e)}`);
    }
});
// ─── Sampling handler ──────────────────────────────────────────────────────────
// This demonstrates how the server can request LLM completions from the client.
// The client must support the sampling capability.
server.setRequestHandler(CreateMessageRequestSchema, async (request) => {
    // This handler is called when OTHER servers/clients ask THIS server for completions.
    // In practice, the server calls server.createMessage() to ask the CLIENT for completions.
    logger.info('CreateMessage request received (sampling)');
    const { messages, maxTokens = 1024 } = request.params;
    const lastMessage = messages[messages.length - 1];
    const userText = typeof lastMessage?.content === 'object' && 'text' in lastMessage.content
        ? lastMessage.content.text
        : JSON.stringify(lastMessage?.content);
    // Echo back for demo purposes (in production, this would proxy to an LLM)
    return {
        role: 'assistant',
        content: {
            type: 'text',
            text: `[Sampling echo] Received ${messages.length} message(s). Last: "${String(userText).slice(0, 100)}"`,
        },
        model: 'advanced-mcp-server-echo',
        stopReason: 'endTurn',
    };
});
// ─── Error handling ───────────────────────────────────────────────────────────
server.onerror = (error) => {
    logger.error('Server error:', error);
};
process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception:', err);
});
process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection:', reason);
});
// ─── Graceful shutdown ────────────────────────────────────────────────────────
process.on('SIGINT', () => { logger.info('Shutting down (SIGINT)'); process.exit(0); });
process.on('SIGTERM', () => { logger.info('Shutting down (SIGTERM)'); process.exit(0); });
// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    logger.info('═══════════════════════════════════════════');
    logger.info('  Advanced MCP Server v1.0.0 — Running');
    logger.info('═══════════════════════════════════════════');
    logger.info(`  Tools:     ${allTools.length}`);
    logger.info(`  Resources: ${getStaticResources().length} static + ${getResourceTemplates().length} templates`);
    logger.info(`  Prompts:   ${allPrompts.length}`);
    logger.info(`  Sampling:  enabled`);
    logger.info('═══════════════════════════════════════════');
    // Demonstrate server-side sampling: ask the client's LLM for a greeting
    // (only works if the connected client supports sampling)
    try {
        const greeting = await server.createMessage({
            messages: [
                {
                    role: 'user',
                    content: { type: 'text', text: 'Say "Advanced MCP Server is ready!" in one sentence.' },
                },
            ],
            maxTokens: 64,
            includeContext: 'none',
        });
        logger.info(`Sampling response: ${JSON.stringify(greeting.content)}`);
    }
    catch (e) {
        logger.debug('Sampling not supported by client (this is normal)');
    }
}
main().catch((err) => {
    logger.error('Fatal startup error:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map