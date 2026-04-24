import { execFile } from 'child_process';
import { promisify } from 'util';
import { platform, cpus, totalmem, freemem, uptime, homedir, tmpdir } from 'os';
import { logger } from '../utils/logger.js';
const execFileAsync = promisify(execFile);
// ─── Blocked patterns ─────────────────────────────────────────────────────────
const BLOCKED_PATTERNS = [
    /rm\s+-rf\s+\/(?!tmp)/i,
    /format\s+[a-z]:/i,
    /del\s+\/[fs]/i,
    /shutdown/i,
    /reboot/i,
    /mkfs/i,
    /dd\s+if=/i,
    />\s*\/dev\/sd/i,
    /curl.*\|\s*(bash|sh|cmd)/i,
    /wget.*\|\s*(bash|sh|cmd)/i,
    /\bchmod\s+777\s+\//i,
];
export const systemTools = [
    {
        name: 'run_command',
        description: 'Execute a shell command and return stdout/stderr. Use with caution.',
        inputSchema: {
            type: 'object',
            properties: {
                command: {
                    type: 'string',
                    description: 'Shell command to execute (e.g. "node --version", "npm list", "git status")',
                },
                working_directory: {
                    type: 'string',
                    description: 'Working directory for the command (default: server root)',
                },
                timeout_ms: {
                    type: 'number',
                    description: 'Timeout in milliseconds (default 15000, max 60000)',
                    default: 15000,
                },
                env: {
                    type: 'object',
                    description: 'Additional environment variables',
                    additionalProperties: { type: 'string' },
                },
            },
            required: ['command'],
        },
    },
    {
        name: 'system_info',
        description: 'Get information about the current system: OS, CPU, memory, Node.js version, environment.',
        inputSchema: {
            type: 'object',
            properties: {
                include_env: {
                    type: 'boolean',
                    description: 'Include safe environment variables (excludes secrets)',
                    default: false,
                },
            },
        },
    },
    {
        name: 'process_list',
        description: 'List running Node.js processes and the current process info.',
        inputSchema: {
            type: 'object',
            properties: {},
        },
    },
];
function text(s) {
    return [{ type: 'text', text: s }];
}
function err(s) {
    return { content: text(`Error: ${s}`), isError: true };
}
export async function handleSystemTool(name, args) {
    try {
        switch (name) {
            case 'run_command': return await runCommandTool(args);
            case 'system_info': return systemInfoTool(args);
            case 'process_list': return processListTool();
            default: return err(`Unknown system tool: ${name}`);
        }
    }
    catch (e) {
        logger.error(`System tool error [${name}]:`, e);
        return err(e instanceof Error ? e.message : String(e));
    }
}
// ─── Implementations ─────────────────────────────────────────────────────────
async function runCommandTool(args) {
    const command = String(args.command);
    const cwd = args.working_directory ?? process.cwd();
    const timeout = Math.min(args.timeout_ms ?? 15000, 60000);
    const extraEnv = args.env ?? {};
    // Safety check
    for (const pattern of BLOCKED_PATTERNS) {
        if (pattern.test(command)) {
            return err(`Command blocked for safety reasons: matches pattern ${pattern.source}`);
        }
    }
    logger.info(`run_command: ${command} (cwd: ${cwd})`);
    // Parse command into executable + args
    const parts = parseCommand(command);
    if (parts.length === 0)
        return err('Empty command');
    const [executable, ...cmdArgs] = parts;
    try {
        const { stdout, stderr } = await execFileAsync(executable, cmdArgs, {
            cwd,
            timeout,
            env: { ...process.env, ...extraEnv },
            maxBuffer: 1024 * 1024, // 1 MB
        });
        const lines = [`Command: ${command}`, `Exit: 0`, ''];
        if (stdout)
            lines.push('--- stdout ---', stdout.trimEnd());
        if (stderr)
            lines.push('--- stderr ---', stderr.trimEnd());
        if (!stdout && !stderr)
            lines.push('(no output)');
        return { content: text(lines.join('\n')) };
    }
    catch (e) {
        const execErr = e;
        const lines = [
            `Command: ${command}`,
            `Exit: ${execErr.code ?? 1}`,
            '',
        ];
        if (execErr.stdout)
            lines.push('--- stdout ---', execErr.stdout.trimEnd());
        if (execErr.stderr)
            lines.push('--- stderr ---', execErr.stderr.trimEnd());
        if (!execErr.stdout && !execErr.stderr)
            lines.push(execErr.message);
        return { content: text(lines.join('\n')), isError: true };
    }
}
function systemInfoTool(args) {
    const includeEnv = Boolean(args.include_env ?? false);
    const SAFE_ENV_KEYS = ['PATH', 'HOME', 'USER', 'USERPROFILE', 'USERNAME', 'COMPUTERNAME',
        'NODE_ENV', 'npm_config_prefix', 'APPDATA', 'TEMP', 'TMP', 'OS', 'PROCESSOR_ARCHITECTURE'];
    const info = {
        os: {
            platform: platform(),
            type: process.platform,
            arch: process.arch,
            version: process.version,
            uptime_s: Math.floor(uptime()),
        },
        cpu: {
            model: cpus()[0]?.model ?? 'Unknown',
            cores: cpus().length,
            speed_mhz: cpus()[0]?.speed ?? 0,
        },
        memory: {
            total: formatBytes(totalmem()),
            free: formatBytes(freemem()),
            used: formatBytes(totalmem() - freemem()),
            percent_used: ((1 - freemem() / totalmem()) * 100).toFixed(1) + '%',
        },
        node: {
            version: process.version,
            versions: process.versions,
            pid: process.pid,
            cwd: process.cwd(),
            home: homedir(),
            tmp: tmpdir(),
        },
    };
    if (includeEnv) {
        info.environment = Object.fromEntries(Object.entries(process.env)
            .filter(([k]) => SAFE_ENV_KEYS.some(s => k.toUpperCase().includes(s)))
            .map(([k, v]) => [k, v]));
    }
    return { content: text(JSON.stringify(info, null, 2)) };
}
function processListTool() {
    const info = {
        current_process: {
            pid: process.pid,
            ppid: process.ppid,
            title: process.title,
            argv: process.argv,
            cwd: process.cwd(),
            uptime_s: process.uptime().toFixed(1),
            memory: {
                rss: formatBytes(process.memoryUsage().rss),
                heapUsed: formatBytes(process.memoryUsage().heapUsed),
                heapTotal: formatBytes(process.memoryUsage().heapTotal),
                external: formatBytes(process.memoryUsage().external),
            },
            versions: process.versions,
        },
    };
    return { content: text(JSON.stringify(info, null, 2)) };
}
// ─── Helpers ──────────────────────────────────────────────────────────────────
function parseCommand(command) {
    const parts = [];
    let current = '';
    let inQuote = null;
    for (let i = 0; i < command.length; i++) {
        const ch = command[i];
        if (inQuote) {
            if (ch === inQuote) {
                inQuote = null;
            }
            else {
                current += ch;
            }
        }
        else if (ch === '"' || ch === "'") {
            inQuote = ch;
        }
        else if (ch === ' ' || ch === '\t') {
            if (current) {
                parts.push(current);
                current = '';
            }
        }
        else {
            current += ch;
        }
    }
    if (current)
        parts.push(current);
    return parts;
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
//# sourceMappingURL=system.js.map