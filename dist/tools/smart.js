import { readdir, stat, readFile } from 'fs/promises';
import { join, extname, basename, relative } from 'path';
import { homedir } from 'os';
import { existsSync } from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { logger } from '../utils/logger.js';
const execAsync = promisify(execFile);
// ─── Common search roots ──────────────────────────────────────────────────────
function getCommonRoots() {
    const home = homedir();
    const roots = [
        join(home, 'Desktop'),
        join(home, 'Documents'),
        join(home, 'Downloads'),
        join(home, 'Pictures'),
        'C:\\xampp\\htdocs',
        home,
    ];
    return roots.filter(existsSync);
}
// ─── Tool definitions ─────────────────────────────────────────────────────────
export const smartTools = [
    {
        name: 'find_file',
        description: 'Smart file finder. Search for files by partial name or extension WITHOUT needing to know the full path. ' +
            'Searches Desktop, Documents, Downloads, and projects automatically. ' +
            'Examples: "resume", "*.pdf", "config.json", "index.php".',
        inputSchema: {
            type: 'object',
            properties: {
                name: {
                    type: 'string',
                    description: 'File name, partial name, or pattern (e.g. "resume", "*.ts", "package")',
                },
                search_in: {
                    type: 'string',
                    enum: ['everywhere', 'desktop', 'documents', 'downloads', 'projects', 'custom'],
                    description: 'Where to search (default: everywhere common)',
                    default: 'everywhere',
                },
                custom_path: {
                    type: 'string',
                    description: 'Custom directory to search in (when search_in is "custom")',
                },
                max_results: { type: 'number', description: 'Max results to return (default 20)', default: 20 },
            },
            required: ['name'],
        },
    },
    {
        name: 'recent_files',
        description: 'Find files recently created or modified in the last N hours. ' +
            'Great for finding files you were working on without knowing their names.',
        inputSchema: {
            type: 'object',
            properties: {
                hours: { type: 'number', description: 'How many hours back to look (default 24)', default: 24 },
                directory: { type: 'string', description: 'Specific directory to check (default: common locations)' },
                extensions: { type: 'array', items: { type: 'string' }, description: 'Filter by extensions, e.g. [".ts",".php"]' },
                max_results: { type: 'number', description: 'Max results (default 20)', default: 20 },
            },
        },
    },
    {
        name: 'explore_project',
        description: 'Intelligently analyze a project directory. Detects project type (Node.js, PHP, Python, etc.), ' +
            'reads key config files, lists important files, and gives a full structural summary. ' +
            'Use this to quickly understand any codebase.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Project path (default: current working directory)' },
            },
        },
    },
    {
        name: 'get_context',
        description: 'Get comprehensive context about what is currently happening on this computer: ' +
            'open windows/apps, clipboard content, recently modified files, running processes, system info. ' +
            'Use this FIRST to understand the user\'s current environment before helping them.',
        inputSchema: {
            type: 'object',
            properties: {
                include_clipboard: { type: 'boolean', description: 'Include clipboard content', default: true },
                include_windows: { type: 'boolean', description: 'Include open windows list', default: true },
                include_recent_files: { type: 'boolean', description: 'Include recently modified files', default: true },
                include_processes: { type: 'boolean', description: 'Include running processes', default: false },
            },
        },
    },
];
const tx = (s) => [{ type: 'text', text: s }];
const er = (s) => ({ content: tx(`Error: ${s}`), isError: true });
export async function handleSmartTool(name, args) {
    try {
        switch (name) {
            case 'find_file': return await findFileTool(args);
            case 'recent_files': return await recentFilesTool(args);
            case 'explore_project': return await exploreProjectTool(args);
            case 'get_context': return await getContextTool(args);
            default: return er(`Unknown smart tool: ${name}`);
        }
    }
    catch (e) {
        logger.error(`Smart tool error [${name}]:`, e);
        return er(e instanceof Error ? e.message : String(e));
    }
}
// ─── find_file ────────────────────────────────────────────────────────────────
async function findFileTool(args) {
    const namePattern = String(args.name);
    const searchIn = String(args.search_in ?? 'everywhere');
    const customPath = args.custom_path;
    const maxResults = args.max_results ?? 20;
    const home = homedir();
    const roots = (() => {
        switch (searchIn) {
            case 'desktop': return [join(home, 'Desktop')];
            case 'documents': return [join(home, 'Documents')];
            case 'downloads': return [join(home, 'Downloads')];
            case 'projects': return ['C:\\xampp\\htdocs', join(home, 'Documents'), join(home, 'Desktop')];
            case 'custom': return customPath ? [customPath] : getCommonRoots();
            default: return getCommonRoots();
        }
    })().filter(existsSync);
    if (roots.length === 0)
        return er('No valid search directories found.');
    const regex = patternToRegex(namePattern);
    const matches = [];
    for (const root of roots) {
        if (matches.length >= maxResults)
            break;
        await walkFind(root, regex, matches, maxResults, 0, 5);
    }
    if (matches.length === 0) {
        return { content: tx(`No files found matching "${namePattern}".\n\nSearched in:\n${roots.join('\n')}`) };
    }
    matches.sort((a, b) => b.modified.getTime() - a.modified.getTime());
    const lines = matches.map((m, i) => `${i + 1}. ${m.path}\n   ${formatBytes(m.size)} — modified ${timeAgo(m.modified)}`);
    return { content: tx(`Found ${matches.length} match(es) for "${namePattern}":\n\n${lines.join('\n\n')}`) };
}
async function walkFind(dir, regex, results, max, depth, maxDepth) {
    if (depth > maxDepth || results.length >= max)
        return;
    let items;
    try {
        items = await readdir(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const item of items) {
        if (results.length >= max)
            break;
        if (item.name.startsWith('.'))
            continue;
        const fp = join(dir, item.name);
        if (item.isDirectory()) {
            await walkFind(fp, regex, results, max, depth + 1, maxDepth);
        }
        else if (item.isFile() && regex.test(item.name)) {
            const s = await stat(fp).catch(() => null);
            if (s)
                results.push({ path: fp, size: s.size, modified: s.mtime });
        }
    }
}
// ─── recent_files ─────────────────────────────────────────────────────────────
async function recentFilesTool(args) {
    const hours = args.hours ?? 24;
    const directory = args.directory;
    const extensions = args.extensions;
    const maxResults = args.max_results ?? 20;
    const cutoff = new Date(Date.now() - hours * 3600 * 1000);
    const roots = directory ? [directory] : getCommonRoots();
    const files = [];
    for (const root of roots) {
        if (!existsSync(root))
            continue;
        await walkRecent(root, cutoff, extensions, files, maxResults, 0, 4);
    }
    if (files.length === 0) {
        return { content: tx(`No files modified in the last ${hours} hour(s).`) };
    }
    files.sort((a, b) => b.modified.getTime() - a.modified.getTime());
    const lines = files.slice(0, maxResults).map((f, i) => `${i + 1}. ${f.path}\n   ${formatBytes(f.size)} — ${f.modified.toLocaleString()}`);
    return { content: tx(`Files modified in the last ${hours} hour(s) (${files.length}):\n\n${lines.join('\n\n')}`) };
}
async function walkRecent(dir, cutoff, extensions, results, max, depth, maxDepth) {
    if (depth > maxDepth || results.length >= max)
        return;
    let items;
    try {
        items = await readdir(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const item of items) {
        if (results.length >= max)
            break;
        if (item.name.startsWith('.'))
            continue;
        const fp = join(dir, item.name);
        if (item.isDirectory()) {
            const SKIP = ['node_modules', '.git', 'dist', 'build', '__pycache__', 'vendor'];
            if (SKIP.includes(item.name))
                continue;
            await walkRecent(fp, cutoff, extensions, results, max, depth + 1, maxDepth);
        }
        else if (item.isFile()) {
            if (extensions && !extensions.includes(extname(item.name)))
                continue;
            const s = await stat(fp).catch(() => null);
            if (s && s.mtime >= cutoff) {
                results.push({ path: fp, size: s.size, modified: s.mtime });
            }
        }
    }
}
// ─── explore_project ──────────────────────────────────────────────────────────
const PROJECT_SIGNATURES = [
    { file: 'package.json', type: 'Node.js/JavaScript', readFile: true },
    { file: 'composer.json', type: 'PHP (Composer)', readFile: true },
    { file: 'requirements.txt', type: 'Python', readFile: false },
    { file: 'pyproject.toml', type: 'Python (pyproject)', readFile: true },
    { file: 'Cargo.toml', type: 'Rust', readFile: true },
    { file: 'go.mod', type: 'Go', readFile: true },
    { file: 'pom.xml', type: 'Java (Maven)', readFile: false },
    { file: 'build.gradle', type: 'Java/Kotlin (Gradle)', readFile: false },
    { file: 'Gemfile', type: 'Ruby', readFile: false },
    { file: 'pubspec.yaml', type: 'Dart/Flutter', readFile: true },
    { file: 'CMakeLists.txt', type: 'C/C++ (CMake)', readFile: false },
    { file: 'tsconfig.json', type: 'TypeScript', readFile: true },
    { file: '.htaccess', type: 'Apache/PHP web app', readFile: false },
    { file: 'index.php', type: 'PHP web app', readFile: false },
    { file: 'artisan', type: 'Laravel', readFile: false },
    { file: 'manage.py', type: 'Django', readFile: false },
    { file: 'next.config.js', type: 'Next.js', readFile: false },
    { file: 'vite.config.ts', type: 'Vite', readFile: false },
    { file: 'webpack.config.js', type: 'Webpack', readFile: false },
    { file: 'docker-compose.yml', type: 'Docker Compose', readFile: true },
    { file: 'Dockerfile', type: 'Docker', readFile: false },
];
const IMPORTANT_FILES = [
    'README.md', 'README.txt', 'README', '.env.example', '.env',
    'index.js', 'index.ts', 'main.js', 'main.ts', 'app.js', 'app.ts',
    'index.php', 'app.php', 'config.php',
    '.gitignore', 'Makefile', 'Dockerfile',
];
async function exploreProjectTool(args) {
    const projectPath = String(args.path ?? process.cwd());
    if (!existsSync(projectPath))
        return er(`Directory not found: ${projectPath}`);
    const parts = [`# Project Analysis: ${projectPath}\n`];
    // Detect project types
    const detectedTypes = [];
    const configContents = [];
    for (const sig of PROJECT_SIGNATURES) {
        const fp = join(projectPath, sig.file);
        if (existsSync(fp)) {
            detectedTypes.push(`${sig.type}  (${sig.file})`);
            if (sig.readFile) {
                try {
                    const content = await readFile(fp, 'utf-8');
                    configContents.push(`\n### ${sig.file}\n\`\`\`\n${content.slice(0, 1500)}\n\`\`\``);
                }
                catch { /* skip */ }
            }
        }
    }
    parts.push(`## Project Type(s)\n${detectedTypes.length ? detectedTypes.join('\n') : 'Unknown (no recognized config files)'}`);
    // Git info
    if (existsSync(join(projectPath, '.git'))) {
        try {
            const { stdout: branch } = await execAsync('git', ['-C', projectPath, 'branch', '--show-current']);
            const { stdout: lastCommit } = await execAsync('git', ['-C', projectPath, 'log', '--oneline', '-5']);
            const { stdout: status } = await execAsync('git', ['-C', projectPath, 'status', '--short']);
            parts.push(`\n## Git Repository\n- Branch: ${branch.trim()}\n- Status:\n${status.trim() || '  (clean)'}\n- Last commits:\n${lastCommit.trim()}`);
        }
        catch { /* not a git repo or git not available */ }
    }
    // Directory structure (top-level)
    let items;
    try {
        items = await readdir(projectPath, { withFileTypes: true });
    }
    catch (e) {
        return er(`Cannot read directory: ${e instanceof Error ? e.message : String(e)}`);
    }
    const SKIP = ['node_modules', '.git', 'dist', 'build', 'vendor', '__pycache__', '.venv', 'coverage'];
    const dirs = items.filter(i => i.isDirectory() && !SKIP.includes(i.name) && !i.name.startsWith('.')).map(i => `📁 ${i.name}/`);
    const files = items.filter(i => i.isFile() && !i.name.startsWith('.')).map(i => `📄 ${i.name}`);
    parts.push(`\n## Directory Structure (top-level)\n${[...dirs, ...files].join('\n')}`);
    // Important files
    const found = IMPORTANT_FILES.filter(f => existsSync(join(projectPath, f)));
    if (found.length > 0) {
        parts.push(`\n## Key Files\n${found.join(', ')}`);
    }
    // Source stats
    try {
        const srcStats = await countSourceFiles(projectPath, SKIP);
        if (srcStats.length > 0) {
            parts.push(`\n## Source Files\n${srcStats.map(s => `${s.ext.padEnd(10)} ${s.count} files`).join('\n')}`);
        }
    }
    catch { /* skip */ }
    // Config file contents
    if (configContents.length > 0) {
        parts.push('\n## Config File Contents' + configContents.join(''));
    }
    // README if available
    const readmePath = ['README.md', 'README.txt', 'README'].map(f => join(projectPath, f)).find(existsSync);
    if (readmePath) {
        try {
            const readme = await readFile(readmePath, 'utf-8');
            parts.push(`\n## README\n${readme.slice(0, 2000)}${readme.length > 2000 ? '\n[truncated]' : ''}`);
        }
        catch { /* skip */ }
    }
    return { content: tx(parts.join('\n')) };
}
async function countSourceFiles(dir, skip) {
    const counts = {};
    const walk = async (d, depth) => {
        if (depth > 4)
            return;
        const items = await readdir(d, { withFileTypes: true }).catch(() => []);
        for (const item of items) {
            if (item.name.startsWith('.') || skip.includes(item.name))
                continue;
            const fp = join(d, item.name);
            if (item.isDirectory())
                await walk(fp, depth + 1);
            else if (item.isFile()) {
                const ext = extname(item.name) || basename(item.name);
                counts[ext] = (counts[ext] ?? 0) + 1;
            }
        }
    };
    await walk(dir, 0);
    return Object.entries(counts)
        .filter(([, c]) => c > 0)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 15)
        .map(([ext, count]) => ({ ext, count }));
}
// ─── get_context ──────────────────────────────────────────────────────────────
async function getContextTool(args) {
    const inclClipboard = args.include_clipboard !== false;
    const inclWindows = args.include_windows !== false;
    const inclRecentFiles = args.include_recent_files !== false;
    const inclProcesses = Boolean(args.include_processes ?? false);
    const sections = ['# Current System Context\n'];
    // System snapshot
    sections.push(`## System\n- Time: ${new Date().toLocaleString()}\n- CWD: ${process.cwd()}\n- Node: ${process.version}`);
    // Open windows
    if (inclWindows) {
        try {
            const { stdout } = await psRun(`
        Get-Process | Where-Object { $_.MainWindowTitle -ne '' } |
          Sort-Object MainWindowTitle |
          Select-Object @{n='app';e={$_.ProcessName}},@{n='title';e={$_.MainWindowTitle}} |
          ConvertTo-Json -Compress
      `);
            let windows = JSON.parse(stdout.trim());
            if (!Array.isArray(windows))
                windows = [windows];
            sections.push(`\n## Open Windows (${windows.length})\n${windows.map((w) => `• [${w.app}] ${w.title}`).join('\n')}`);
        }
        catch {
            sections.push('\n## Open Windows\n(Unable to retrieve)');
        }
    }
    // Clipboard
    if (inclClipboard) {
        try {
            const { stdout } = await psRun('Get-Clipboard');
            const clip = stdout.trim();
            sections.push(`\n## Clipboard\n${clip ? clip.slice(0, 500) + (clip.length > 500 ? '\n[truncated]' : '') : '(empty)'}`);
        }
        catch {
            sections.push('\n## Clipboard\n(Unable to read)');
        }
    }
    // Recent files
    if (inclRecentFiles) {
        const cutoff = new Date(Date.now() - 2 * 3600 * 1000); // last 2 hours
        const roots = getCommonRoots();
        const files = [];
        for (const root of roots) {
            await walkRecent(root, cutoff, undefined, files.map(f => ({ ...f, size: 0 })), 15, 0, 3);
        }
        // Re-do with size
        const recentWithSize = [];
        for (const root of roots) {
            if (!existsSync(root))
                continue;
            await walkRecent(root, cutoff, undefined, recentWithSize, 15, 0, 3);
        }
        recentWithSize.sort((a, b) => b.modified.getTime() - a.modified.getTime());
        if (recentWithSize.length > 0) {
            const lines = recentWithSize.slice(0, 10).map(f => `• ${relative(homedir(), f.path)} (${timeAgo(f.modified)})`);
            sections.push(`\n## Recently Modified Files (last 2h)\n${lines.join('\n')}`);
        }
        else {
            sections.push('\n## Recently Modified Files\n(none in last 2 hours)');
        }
    }
    // Running processes
    if (inclProcesses) {
        try {
            const { stdout } = await psRun(`
        Get-Process | Sort-Object CPU -Descending | Select-Object -First 15 Name, Id,
          @{n='cpu';e={[math]::Round($_.CPU,1)}},
          @{n='mem_mb';e={[math]::Round($_.WorkingSet/1MB,0)}} |
          ConvertTo-Json -Compress
      `);
            let procs = JSON.parse(stdout.trim());
            if (!Array.isArray(procs))
                procs = [procs];
            sections.push(`\n## Top Processes (by CPU)\n${procs.map((p) => `• ${p.Name} (PID:${p.Id}) CPU:${p.cpu}s Mem:${p.mem_mb}MB`).join('\n')}`);
        }
        catch {
            sections.push('\n## Processes\n(Unable to retrieve)');
        }
    }
    return { content: tx(sections.join('\n')) };
}
// ─── Helpers ──────────────────────────────────────────────────────────────────
async function psRun(command) {
    return execAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command], { timeout: 10000 });
}
function patternToRegex(pattern) {
    if (pattern.startsWith('*.')) {
        // *.ts → match any .ts file
        const ext = pattern.slice(1).replace(/[.+^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`${ext}$`, 'i');
    }
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(escaped, 'i');
}
function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 ** 2)
        return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 ** 3)
        return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
function timeAgo(date) {
    const diff = Date.now() - date.getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1)
        return 'just now';
    if (m < 60)
        return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24)
        return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
}
//# sourceMappingURL=smart.js.map