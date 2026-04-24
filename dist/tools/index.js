import { filesystemTools, handleFilesystemTool } from './filesystem.js';
import { httpTools, handleHttpTool } from './http.js';
import { databaseTools, handleDatabaseTool } from './database.js';
import { systemTools, handleSystemTool } from './system.js';
import { webTools, handleWebTool } from './web.js';
import { windowsTools, handleWindowsTool } from './windows.js';
import { smartTools, handleSmartTool } from './smart.js';
// Combined list of all tools
export const allTools = [
    ...smartTools, // Context-aware tools (listed first — most useful)
    ...webTools, // Web search + fetch
    ...windowsTools, // Windows integration
    ...filesystemTools, // File system
    ...databaseTools, // SQLite database
    ...httpTools, // Raw HTTP
    ...systemTools, // Shell / system info
];
// Dispatch tool calls to the right handler
export async function dispatchTool(name, args) {
    if (smartTools.some(t => t.name === name))
        return handleSmartTool(name, args);
    if (webTools.some(t => t.name === name))
        return handleWebTool(name, args);
    if (windowsTools.some(t => t.name === name))
        return handleWindowsTool(name, args);
    if (filesystemTools.some(t => t.name === name))
        return handleFilesystemTool(name, args);
    if (databaseTools.some(t => t.name === name))
        return handleDatabaseTool(name, args);
    if (httpTools.some(t => t.name === name))
        return handleHttpTool(name, args);
    if (systemTools.some(t => t.name === name))
        return handleSystemTool(name, args);
    return {
        content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        isError: true,
    };
}
//# sourceMappingURL=index.js.map