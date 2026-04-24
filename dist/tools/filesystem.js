import { readFile, writeFile, readdir, stat, mkdir, rm, rename, copyFile, } from 'fs/promises';
import { join, resolve, extname, basename, relative } from 'path';
import { existsSync } from 'fs';
import { logger } from '../utils/logger.js';
// ─── Tool definitions ────────────────────────────────────────────────────────
export const filesystemTools = [
    {
        name: 'read_file',
        description: 'Read the contents of a file. Supports text and base64 output.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Path to the file' },
                encoding: { type: 'string', enum: ['utf-8', 'base64'], default: 'utf-8' },
                max_size_kb: { type: 'number', description: 'Max file size to read in KB (default 1024)', default: 1024 },
            },
            required: ['path'],
        },
    },
    {
        name: 'write_file',
        description: 'Write content to a file. Creates parent directories if needed.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Path to write to' },
                content: { type: 'string', description: 'Content to write' },
                encoding: { type: 'string', enum: ['utf-8', 'base64'], default: 'utf-8' },
                overwrite: { type: 'boolean', description: 'Overwrite if file exists (default true)', default: true },
            },
            required: ['path', 'content'],
        },
    },
    {
        name: 'list_directory',
        description: 'List files and directories at a path with metadata.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Directory path' },
                recursive: { type: 'boolean', description: 'List recursively', default: false },
                include_hidden: { type: 'boolean', description: 'Include hidden files (dot-files)', default: false },
                extensions: { type: 'array', items: { type: 'string' }, description: 'Filter by extensions, e.g. [".ts",".js"]' },
            },
            required: ['path'],
        },
    },
    {
        name: 'search_files',
        description: 'Search for files by name pattern (supports wildcards * and ?).',
        inputSchema: {
            type: 'object',
            properties: {
                base_path: { type: 'string', description: 'Directory to search in' },
                pattern: { type: 'string', description: 'Filename pattern (e.g. "*.ts", "config*")' },
                max_results: { type: 'number', description: 'Maximum results to return', default: 50 },
                case_sensitive: { type: 'boolean', description: 'Case-sensitive match', default: false },
            },
            required: ['base_path', 'pattern'],
        },
    },
    {
        name: 'grep_files',
        description: 'Search file contents for a text or regex pattern.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'File or directory to search' },
                pattern: { type: 'string', description: 'Search pattern (regex supported)' },
                recursive: { type: 'boolean', description: 'Search directories recursively', default: true },
                extensions: { type: 'array', items: { type: 'string' }, description: 'Filter file extensions' },
                max_results: { type: 'number', description: 'Max matching lines to return', default: 100 },
                context_lines: { type: 'number', description: 'Lines of context around each match', default: 0 },
            },
            required: ['path', 'pattern'],
        },
    },
    {
        name: 'file_info',
        description: 'Get metadata for a file or directory (size, timestamps, permissions).',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Path to the file or directory' },
            },
            required: ['path'],
        },
    },
    {
        name: 'create_directory',
        description: 'Create a directory (and all parent directories).',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Directory path to create' },
            },
            required: ['path'],
        },
    },
    {
        name: 'delete_path',
        description: 'Delete a file or directory. Use recursive=true for directories.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Path to delete' },
                recursive: { type: 'boolean', description: 'Delete directory and all contents', default: false },
            },
            required: ['path'],
        },
    },
    {
        name: 'move_path',
        description: 'Move or rename a file or directory.',
        inputSchema: {
            type: 'object',
            properties: {
                source: { type: 'string', description: 'Source path' },
                destination: { type: 'string', description: 'Destination path' },
            },
            required: ['source', 'destination'],
        },
    },
    {
        name: 'copy_file',
        description: 'Copy a file to a new location.',
        inputSchema: {
            type: 'object',
            properties: {
                source: { type: 'string', description: 'Source file path' },
                destination: { type: 'string', description: 'Destination file path' },
                overwrite: { type: 'boolean', description: 'Overwrite if destination exists', default: false },
            },
            required: ['source', 'destination'],
        },
    },
];
function text(s) {
    return [{ type: 'text', text: s }];
}
function err(s) {
    return { content: text(`Error: ${s}`), isError: true };
}
export async function handleFilesystemTool(name, args) {
    try {
        switch (name) {
            case 'read_file': return await readFileTool(args);
            case 'write_file': return await writeFileTool(args);
            case 'list_directory': return await listDirectoryTool(args);
            case 'search_files': return await searchFilesTool(args);
            case 'grep_files': return await grepFilesTool(args);
            case 'file_info': return await fileInfoTool(args);
            case 'create_directory': return await createDirectoryTool(args);
            case 'delete_path': return await deletePathTool(args);
            case 'move_path': return await movePathTool(args);
            case 'copy_file': return await copyFileTool(args);
            default: return err(`Unknown filesystem tool: ${name}`);
        }
    }
    catch (e) {
        logger.error(`Filesystem tool error [${name}]:`, e);
        return err(e instanceof Error ? e.message : String(e));
    }
}
// ─── Implementations ─────────────────────────────────────────────────────────
async function readFileTool(args) {
    const filePath = String(args.path);
    const encoding = args.encoding ?? 'utf-8';
    const maxSizeKb = args.max_size_kb ?? 1024;
    const s = await stat(filePath);
    if (!s.isFile())
        return err(`Not a file: ${filePath}`);
    if (s.size > maxSizeKb * 1024)
        return err(`File too large: ${(s.size / 1024).toFixed(1)} KB (limit ${maxSizeKb} KB)`);
    const buf = await readFile(filePath);
    const content = encoding === 'base64' ? buf.toString('base64') : buf.toString('utf-8');
    return { content: text(`File: ${filePath}\nSize: ${s.size} bytes\n\n${content}`) };
}
async function writeFileTool(args) {
    const filePath = String(args.path);
    const content = String(args.content);
    const encoding = args.encoding ?? 'utf-8';
    const overwrite = args.overwrite !== false;
    if (!overwrite && existsSync(filePath))
        return err(`File already exists: ${filePath}`);
    await mkdir(resolve(filePath, '..'), { recursive: true });
    const buf = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf-8');
    await writeFile(filePath, buf);
    return { content: text(`Written ${buf.length} bytes to ${filePath}`) };
}
async function listDirectoryTool(args) {
    const dirPath = String(args.path);
    const recursive = Boolean(args.recursive ?? false);
    const includeHidden = Boolean(args.include_hidden ?? false);
    const extensions = args.extensions;
    const entries = await collectEntries(dirPath, recursive, includeHidden, extensions);
    const lines = entries.map(e => {
        const icon = e.type === 'directory' ? '📁' : e.type === 'symlink' ? '🔗' : '📄';
        const size = e.size !== undefined ? ` (${formatBytes(e.size)})` : '';
        return `${icon} ${relative(dirPath, e.path)}${size}`;
    });
    const result = [
        `Directory: ${dirPath}`,
        `Total: ${entries.filter(e => e.type === 'file').length} files, ${entries.filter(e => e.type === 'directory').length} directories`,
        '',
        ...lines,
    ].join('\n');
    return { content: text(result) };
}
async function collectEntries(dir, recursive, includeHidden, extensions) {
    const items = await readdir(dir, { withFileTypes: true });
    const results = [];
    for (const item of items) {
        if (!includeHidden && item.name.startsWith('.'))
            continue;
        const fullPath = join(dir, item.name);
        const type = item.isDirectory() ? 'directory' : item.isSymbolicLink() ? 'symlink' : 'file';
        if (type === 'file') {
            if (extensions && !extensions.includes(extname(item.name)))
                continue;
            const s = await stat(fullPath).catch(() => null);
            results.push({ name: item.name, path: fullPath, type, size: s?.size, extension: extname(item.name), modified: s?.mtime.toISOString() });
        }
        else {
            results.push({ name: item.name, path: fullPath, type });
            if (recursive && type === 'directory') {
                const sub = await collectEntries(fullPath, recursive, includeHidden, extensions);
                results.push(...sub);
            }
        }
    }
    return results;
}
async function searchFilesTool(args) {
    const basePath = String(args.base_path);
    const pattern = String(args.pattern);
    const maxResults = args.max_results ?? 50;
    const caseSensitive = Boolean(args.case_sensitive ?? false);
    const regex = patternToRegex(pattern, caseSensitive);
    const matches = [];
    await walkDir(basePath, async (filePath) => {
        if (matches.length >= maxResults)
            return;
        if (regex.test(basename(filePath)))
            matches.push(filePath);
    });
    const result = matches.length
        ? `Found ${matches.length} match(es):\n${matches.join('\n')}`
        : `No files matching "${pattern}" found in ${basePath}`;
    return { content: text(result) };
}
async function grepFilesTool(args) {
    const searchPath = String(args.path);
    const pattern = String(args.pattern);
    const recursive = Boolean(args.recursive ?? true);
    const extensions = args.extensions;
    const maxResults = args.max_results ?? 100;
    const ctxLines = args.context_lines ?? 0;
    const regex = new RegExp(pattern, 'gi');
    const results = [];
    let totalMatches = 0;
    const processFile = async (filePath) => {
        if (totalMatches >= maxResults)
            return;
        try {
            const content = await readFile(filePath, 'utf-8');
            const lines = content.split('\n');
            for (let i = 0; i < lines.length; i++) {
                if (totalMatches >= maxResults)
                    break;
                if (regex.test(lines[i])) {
                    regex.lastIndex = 0;
                    const start = Math.max(0, i - ctxLines);
                    const end = Math.min(lines.length - 1, i + ctxLines);
                    const block = lines.slice(start, end + 1)
                        .map((l, idx) => `${filePath}:${start + idx + 1}: ${l}`)
                        .join('\n');
                    results.push(block);
                    totalMatches++;
                }
                regex.lastIndex = 0;
            }
        }
        catch { /* skip unreadable files */ }
    };
    const s = await stat(searchPath);
    if (s.isFile()) {
        await processFile(searchPath);
    }
    else {
        await walkDir(searchPath, async (fp) => {
            if (extensions && !extensions.includes(extname(fp)))
                return;
            await processFile(fp);
        }, recursive);
    }
    const result = results.length
        ? `Found ${totalMatches} match(es):\n\n${results.join('\n---\n')}`
        : `No matches for "${pattern}"`;
    return { content: text(result) };
}
async function fileInfoTool(args) {
    const filePath = String(args.path);
    const s = await stat(filePath);
    const info = {
        path: filePath,
        type: s.isDirectory() ? 'directory' : s.isSymbolicLink() ? 'symlink' : 'file',
        size: s.isFile() ? formatBytes(s.size) : undefined,
        size_bytes: s.isFile() ? s.size : undefined,
        created: s.birthtime.toISOString(),
        modified: s.mtime.toISOString(),
        accessed: s.atime.toISOString(),
        extension: s.isFile() ? extname(filePath) : undefined,
    };
    return { content: text(JSON.stringify(info, null, 2)) };
}
async function createDirectoryTool(args) {
    const dirPath = String(args.path);
    await mkdir(dirPath, { recursive: true });
    return { content: text(`Directory created: ${dirPath}`) };
}
async function deletePathTool(args) {
    const target = String(args.path);
    const recursive = Boolean(args.recursive ?? false);
    const s = await stat(target);
    if (s.isDirectory() && !recursive)
        return err('Path is a directory. Set recursive=true to delete.');
    await rm(target, { recursive, force: true });
    return { content: text(`Deleted: ${target}`) };
}
async function movePathTool(args) {
    const src = String(args.source);
    const dest = String(args.destination);
    await mkdir(resolve(dest, '..'), { recursive: true });
    await rename(src, dest);
    return { content: text(`Moved: ${src} → ${dest}`) };
}
async function copyFileTool(args) {
    const src = String(args.source);
    const dest = String(args.destination);
    const overwrite = Boolean(args.overwrite ?? false);
    if (!overwrite && existsSync(dest))
        return err(`Destination already exists: ${dest}`);
    await mkdir(resolve(dest, '..'), { recursive: true });
    await copyFile(src, dest);
    return { content: text(`Copied: ${src} → ${dest}`) };
}
// ─── Helpers ──────────────────────────────────────────────────────────────────
async function walkDir(dir, fn, recursive = true) {
    const items = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const item of items) {
        const fp = join(dir, item.name);
        if (item.isDirectory() && recursive)
            await walkDir(fp, fn, recursive);
        else if (item.isFile())
            await fn(fp);
    }
}
function patternToRegex(pattern, caseSensitive) {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${escaped}$`, caseSensitive ? '' : 'i');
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
//# sourceMappingURL=filesystem.js.map