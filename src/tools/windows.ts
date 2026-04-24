import { execFile } from 'child_process';
import { promisify } from 'util';
import { homedir } from 'os';
import { join } from 'path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { logger } from '../utils/logger.js';

const execAsync = promisify(execFile);

// ─── Tool definitions ─────────────────────────────────────────────────────────

export const windowsTools: Tool[] = [
  {
    name: 'open_app',
    description:
      'Open an application on Windows by its common name, or open a URL in the default browser. ' +
      'Examples: "chrome", "vscode", "notepad", "explorer", "calculator", "xampp", "spotify", "word". ' +
      'Pass a URL or file path as "args" to open it directly.',
    inputSchema: {
      type: 'object',
      properties: {
        app:  { type: 'string', description: 'App name or alias (e.g. "chrome", "vscode", "notepad")' },
        args: { type: 'string', description: 'Optional argument — URL, file path, or extra flags' },
      },
      required: ['app'],
    },
  },
  {
    name: 'clipboard_read',
    description: 'Read the current text content from the Windows clipboard.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clipboard_write',
    description: 'Write text to the Windows clipboard so you can paste it anywhere.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to copy to clipboard' },
      },
      required: ['text'],
    },
  },
  {
    name: 'get_open_windows',
    description: 'List all currently open application windows on Windows with their titles and process names.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'show_notification',
    description: 'Show a Windows 10/11 desktop toast notification in the notification area.',
    inputSchema: {
      type: 'object',
      properties: {
        title:   { type: 'string', description: 'Notification title' },
        message: { type: 'string', description: 'Notification body text' },
      },
      required: ['title', 'message'],
    },
  },
  {
    name: 'get_special_paths',
    description: 'Get full paths to special Windows folders: Desktop, Documents, Downloads, Pictures, AppData, etc.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_installed_apps',
    description: 'List installed applications found in common Windows locations (Program Files, Start Menu).',
    inputSchema: { type: 'object', properties: {} },
  },
];

// ─── App name → executable mapping ────────────────────────────────────────────

const APP_MAP: Record<string, string> = {
  // Browsers
  'chrome':         'chrome',
  'google chrome':  'chrome',
  'firefox':        'firefox',
  'edge':           'msedge',
  'microsoft edge': 'msedge',
  'brave':          'brave',
  'opera':          'opera',

  // Code editors
  'vscode':         'code',
  'vs code':        'code',
  'visual studio code': 'code',
  'notepad':        'notepad',
  'notepad++':      'notepad++',
  'sublime':        'sublime_text',
  'atom':           'atom',
  'cursor':         'cursor',

  // Microsoft Office
  'word':           'winword',
  'excel':          'excel',
  'powerpoint':     'powerpnt',
  'outlook':        'outlook',
  'teams':          'teams',
  'onenote':        'onenote',

  // System tools
  'explorer':       'explorer',
  'file explorer':  'explorer',
  'cmd':            'cmd',
  'command prompt': 'cmd',
  'powershell':     'powershell',
  'terminal':       'wt',
  'windows terminal': 'wt',
  'calculator':     'calc',
  'paint':          'mspaint',
  'task manager':   'taskmgr',
  'control panel':  'control',
  'registry':       'regedit',
  'device manager': 'devmgmt.msc',
  'event viewer':   'eventvwr.msc',
  'services':       'services.msc',
  'snipping tool':  'snippingtool',
  'snip':           'snippingtool',
  'screenshot':     'snippingtool',

  // Common apps
  'spotify':        'spotify',
  'discord':        'discord',
  'slack':          'slack',
  'zoom':           'zoom',
  'vlc':            'vlc',
  'winrar':         'winrar',
  '7zip':           '7zfm',
  'steam':          'steam',

  // Dev tools
  'xampp':          'C:\\xampp\\xampp-control.exe',
  'postman':        'postman',
  'git bash':       'C:\\Program Files\\Git\\git-bash.exe',
  'wsl':            'wsl',
  'docker':         'docker desktop',

  // Settings
  'settings':       'ms-settings:',
  'wifi':           'ms-settings:network-wifi',
  'bluetooth':      'ms-settings:bluetooth',
  'display':        'ms-settings:display',
  'sound':          'ms-settings:sound',
  'apps':           'ms-settings:appsfeatures',
};

// ─── Dispatcher ───────────────────────────────────────────────────────────────

type Args = Record<string, unknown>;
const t = (s: string) => [{ type: 'text' as const, text: s }];
const e = (s: string) => ({ content: t(`Error: ${s}`), isError: true });

export async function handleWindowsTool(name: string, args: Args) {
  try {
    switch (name) {
      case 'open_app':           return await openAppTool(args);
      case 'clipboard_read':     return await clipboardReadTool();
      case 'clipboard_write':    return await clipboardWriteTool(args);
      case 'get_open_windows':   return await getOpenWindowsTool();
      case 'show_notification':  return await showNotificationTool(args);
      case 'get_special_paths':  return getSpecialPathsTool();
      case 'list_installed_apps': return await listInstalledAppsTool();
      default: return e(`Unknown windows tool: ${name}`);
    }
  } catch (err) {
    logger.error(`Windows tool error [${name}]:`, err);
    return e(err instanceof Error ? err.message : String(err));
  }
}

// ─── Implementations ──────────────────────────────────────────────────────────

async function openAppTool(args: Args) {
  const appInput = String(args.app).toLowerCase().trim();
  const appArgs  = args.args ? String(args.args) : '';

  // Check if it's a URL — open in default browser
  if (appInput.startsWith('http://') || appInput.startsWith('https://')) {
    await ps(`Start-Process '${sanitizePS(appInput)}'`);
    return { content: t(`Opened URL: ${appInput}`) };
  }

  // Resolve alias
  const resolved = APP_MAP[appInput] ?? appInput;

  // ms-settings: URIs need special handling
  if (resolved.startsWith('ms-settings:')) {
    await ps(`Start-Process '${resolved}'`);
    return { content: t(`Opened Windows Settings: ${resolved}`) };
  }

  // Build PowerShell Start-Process command
  const argsPart = appArgs ? ` -ArgumentList '${sanitizePS(appArgs)}'` : '';
  const cmd = `Start-Process '${sanitizePS(resolved)}'${argsPart}`;

  try {
    await ps(cmd);
    return { content: t(`Opened: ${resolved}${appArgs ? ` with args: ${appArgs}` : ''}`) };
  } catch {
    // Try alternative: open as document/URL via shell
    await ps(`Start-Process '${sanitizePS(appInput)}'`);
    return { content: t(`Opened: ${appInput}`) };
  }
}

async function clipboardReadTool() {
  const result = await ps('Get-Clipboard');
  const text = result.stdout.trim();

  if (!text) return { content: t('Clipboard is empty.') };
  return { content: t(`Clipboard content:\n\n${text}`) };
}

async function clipboardWriteTool(args: Args) {
  const text = String(args.text);
  await ps(`Set-Clipboard -Value '${sanitizePS(text)}'`);
  return { content: t(`Copied to clipboard (${text.length} characters).`) };
}

async function getOpenWindowsTool() {
  const result = await ps(`
    Get-Process |
      Where-Object { $_.MainWindowTitle -ne '' } |
      Sort-Object MainWindowTitle |
      Select-Object @{n='app';e={$_.ProcessName}}, @{n='title';e={$_.MainWindowTitle}}, @{n='pid';e={$_.Id}} |
      ConvertTo-Json -Compress
  `);

  const raw = result.stdout.trim();
  if (!raw) return { content: t('No open windows found.') };

  let windows;
  try {
    windows = JSON.parse(raw);
    if (!Array.isArray(windows)) windows = [windows];
  } catch {
    return { content: t(raw) };
  }

  const lines = (windows as Array<{ app: string; title: string; pid: number }>)
    .map(w => `• [${w.app}] ${w.title}  (PID: ${w.pid})`)
    .join('\n');

  return { content: t(`Open windows (${windows.length}):\n\n${lines}`) };
}

async function showNotificationTool(args: Args) {
  const title   = sanitizePS(String(args.title));
  const message = sanitizePS(String(args.message));

  // Windows 10/11 Toast Notification via WinRT
  const script = `
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>${title}</text><text>${message}</text></binding></visual></toast>')
    $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show($toast)
  `;

  try {
    await ps(script);
  } catch {
    // Fallback: WScript popup
    await ps(`(New-Object -ComObject Wscript.Shell).Popup('${message}', 5, '${title}', 64)`);
  }

  return { content: t(`Notification sent: "${title}" — ${message}`) };
}

function getSpecialPathsTool() {
  const home = homedir();
  const paths = {
    home:       home,
    desktop:    join(home, 'Desktop'),
    documents:  join(home, 'Documents'),
    downloads:  join(home, 'Downloads'),
    pictures:   join(home, 'Pictures'),
    music:      join(home, 'Music'),
    videos:     join(home, 'Videos'),
    appdata:    process.env.APPDATA ?? join(home, 'AppData', 'Roaming'),
    localappdata: process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'),
    temp:       process.env.TEMP ?? process.env.TMP ?? 'C:\\Windows\\Temp',
    program_files:    'C:\\Program Files',
    program_files_x86: 'C:\\Program Files (x86)',
    xampp:      'C:\\xampp',
    xampp_htdocs: 'C:\\xampp\\htdocs',
    windows:    'C:\\Windows',
    system32:   'C:\\Windows\\System32',
  };

  const lines = Object.entries(paths)
    .map(([k, v]) => `${k.padEnd(18)}: ${v}`)
    .join('\n');

  return { content: t(`Special Windows paths:\n\n${lines}`) };
}

async function listInstalledAppsTool() {
  // Get apps from Start Menu (faster & more reliable than registry scan)
  const result = await ps(`
    $paths = @(
      "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs",
      "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs"
    )
    $apps = @()
    foreach ($path in $paths) {
      if (Test-Path $path) {
        $apps += Get-ChildItem -Path $path -Recurse -Filter "*.lnk" |
          Select-Object -ExpandProperty BaseName
      }
    }
    $apps | Sort-Object -Unique | ConvertTo-Json -Compress
  `);

  const raw = result.stdout.trim();
  if (!raw) return { content: t('No installed apps found in Start Menu.') };

  let apps: string[];
  try {
    apps = JSON.parse(raw);
    if (!Array.isArray(apps)) apps = [apps as unknown as string];
  } catch {
    return { content: t(raw) };
  }

  return { content: t(`Installed apps (${apps.length}):\n${apps.join('\n')}`) };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function ps(command: string): Promise<{ stdout: string; stderr: string }> {
  return execAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle', 'Hidden',
    '-Command', command,
  ], { timeout: 15000 });
}

/** Escape single quotes for PowerShell string literals */
function sanitizePS(s: string): string {
  return s.replace(/'/g, "''");
}
