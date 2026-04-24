import type { Prompt } from '@modelcontextprotocol/sdk/types.js';

// ─── Prompt definitions ────────────────────────────────────────────────────────

export const allPrompts: Prompt[] = [
  {
    name: 'code_review',
    description: 'Perform a thorough code review with security, performance, and style analysis.',
    arguments: [
      { name: 'code',     description: 'The code to review',                                 required: true },
      { name: 'language', description: 'Programming language (e.g. TypeScript, Python, PHP)', required: false },
      { name: 'focus',    description: 'Review focus: "security" | "performance" | "style" | "all"', required: false },
    ],
  },
  {
    name: 'debug_error',
    description: 'Analyze an error and suggest fixes with step-by-step debugging guidance.',
    arguments: [
      { name: 'error',    description: 'Error message or stack trace',                       required: true },
      { name: 'code',     description: 'Relevant code where the error occurred',             required: false },
      { name: 'context',  description: 'Additional context (environment, recent changes, etc.)', required: false },
    ],
  },
  {
    name: 'write_tests',
    description: 'Generate comprehensive unit tests for a given function or module.',
    arguments: [
      { name: 'code',       description: 'Code to write tests for',                          required: true },
      { name: 'language',   description: 'Language/runtime',                                 required: false },
      { name: 'framework',  description: 'Test framework (e.g. Jest, Vitest, pytest, PHPUnit)', required: false },
      { name: 'style',      description: 'Test style: "unit" | "integration" | "e2e"',       required: false },
    ],
  },
  {
    name: 'explain_code',
    description: 'Explain what a piece of code does, how it works, and its key concepts.',
    arguments: [
      { name: 'code',   description: 'Code to explain',                                      required: true },
      { name: 'level',  description: 'Explanation depth: "beginner" | "intermediate" | "expert"', required: false },
      { name: 'focus',  description: 'What to focus on: "overview" | "line-by-line" | "architecture"', required: false },
    ],
  },
  {
    name: 'optimize_code',
    description: 'Suggest performance, readability, and maintainability improvements.',
    arguments: [
      { name: 'code',   description: 'Code to optimize',                                     required: true },
      { name: 'goal',   description: 'Optimization goal: "performance" | "readability" | "memory" | "all"', required: false },
      { name: 'constraints', description: 'Constraints to respect (e.g. "keep same API", "no new deps")', required: false },
    ],
  },
  {
    name: 'generate_docs',
    description: 'Generate comprehensive documentation (JSDoc, docstrings, README, or API docs).',
    arguments: [
      { name: 'code',   description: 'Code to document',                                     required: true },
      { name: 'format', description: 'Doc format: "jsdoc" | "docstring" | "markdown" | "openapi"', required: false },
      { name: 'audience', description: 'Target audience: "developer" | "user" | "api-consumer"', required: false },
    ],
  },
  {
    name: 'sql_helper',
    description: 'Get help writing, optimizing, or understanding SQL queries.',
    arguments: [
      { name: 'task',   description: 'What you want to do (e.g. "find all users with no posts")', required: true },
      { name: 'schema', description: 'Database schema (optional, will use the connected DB)',  required: false },
      { name: 'dialect', description: 'SQL dialect: "sqlite" | "mysql" | "postgresql" | "mssql"', required: false },
    ],
  },
  {
    name: 'refactor',
    description: 'Refactor code to improve structure, apply design patterns, or reduce complexity.',
    arguments: [
      { name: 'code',    description: 'Code to refactor',                                    required: true },
      { name: 'target',  description: 'Refactoring goal (e.g. "extract functions", "apply SOLID", "reduce nesting")', required: false },
      { name: 'language', description: 'Programming language',                               required: false },
    ],
  },
];

// ─── Prompt builders ───────────────────────────────────────────────────────────

type PromptArgs = Record<string, string | undefined>;

export function buildPrompt(name: string, args: PromptArgs) {
  switch (name) {
    case 'code_review':    return buildCodeReview(args);
    case 'debug_error':    return buildDebugError(args);
    case 'write_tests':    return buildWriteTests(args);
    case 'explain_code':   return buildExplainCode(args);
    case 'optimize_code':  return buildOptimizeCode(args);
    case 'generate_docs':  return buildGenerateDocs(args);
    case 'sql_helper':     return buildSqlHelper(args);
    case 'refactor':       return buildRefactor(args);
    default: throw new Error(`Unknown prompt: ${name}`);
  }
}

// ─── Individual builders ───────────────────────────────────────────────────────

function buildCodeReview({ code, language, focus = 'all' }: PromptArgs) {
  const lang = language ? ` (${language})` : '';
  const sections = {
    all:         ['Security vulnerabilities and injection risks', 'Performance bottlenecks', 'Code style and readability', 'Error handling and edge cases', 'Maintainability and architecture'],
    security:    ['Injection vulnerabilities (SQL, XSS, command)', 'Authentication/authorization issues', 'Sensitive data exposure', 'Unsafe dependencies or APIs'],
    performance: ['Algorithmic complexity (Big-O)', 'Unnecessary iterations or allocations', 'Caching opportunities', 'Database query efficiency'],
    style:       ['Naming conventions and clarity', 'Function length and single responsibility', 'Code duplication (DRY)', 'Comment quality'],
  };
  const checks = sections[focus as keyof typeof sections] ?? sections.all;

  return {
    description: `Code review${lang} with focus on ${focus}`,
    messages: [userMessage(`You are an expert code reviewer. Perform a thorough review of the following code${lang}.

## Review Checklist
${checks.map((c, i) => `${i + 1}. ${c}`).join('\n')}

## Format
For each issue found:
- **Severity**: Critical / High / Medium / Low / Info
- **Location**: Line number or function name
- **Issue**: Clear description
- **Suggestion**: How to fix it (with code example if helpful)

End with a summary rating (1-10) and top 3 action items.

## Code to Review
\`\`\`${language ?? ''}
${code}
\`\`\``)],
  };
}

function buildDebugError({ error, code, context }: PromptArgs) {
  const parts = [
    'You are an expert debugger. Analyze the error below and provide a clear fix.',
    '',
    '## Error',
    '```',
    error,
    '```',
  ];

  if (code) {
    parts.push('', '## Relevant Code', '```', code, '```');
  }
  if (context) {
    parts.push('', '## Context', context);
  }

  parts.push('',
    '## What I need from you:',
    '1. **Root Cause** – What exactly is causing this error?',
    '2. **Fix** – Provide the corrected code',
    '3. **Explanation** – Why does the fix work?',
    '4. **Prevention** – How to avoid this in the future?',
  );

  return {
    description: 'Debug error analysis',
    messages: [userMessage(parts.join('\n'))],
  };
}

function buildWriteTests({ code, language, framework, style = 'unit' }: PromptArgs) {
  const lang = language ?? 'TypeScript';
  const fw   = framework ?? (lang === 'Python' ? 'pytest' : lang === 'PHP' ? 'PHPUnit' : 'Jest');

  return {
    description: `Generate ${style} tests with ${fw}`,
    messages: [userMessage(`You are a testing expert. Write comprehensive ${style} tests for the following code.

## Requirements
- Framework: **${fw}**
- Language: **${lang}**
- Style: **${style}**
- Cover: happy paths, edge cases, error cases, boundary conditions
- Use descriptive test names that explain what is being tested
- Include setup/teardown where appropriate
- Mock external dependencies

## Code to Test
\`\`\`${lang.toLowerCase()}
${code}
\`\`\`

Write the complete test file. Explain any non-obvious test cases with a brief comment.`)],
  };
}

function buildExplainCode({ code, level = 'intermediate', focus = 'overview' }: PromptArgs) {
  const levelGuide = {
    beginner:     'Assume no prior knowledge. Use simple language and real-world analogies.',
    intermediate: 'Assume basic programming knowledge. Focus on patterns and purpose.',
    expert:       'Go deep on technical details, trade-offs, and design decisions.',
  };

  const focusGuide = {
    overview:      'Provide a high-level summary, then key concepts and flow.',
    'line-by-line': 'Walk through each important line explaining what it does and why.',
    architecture:  'Focus on design patterns, data flow, and architectural decisions.',
  };

  return {
    description: `Explain code at ${level} level`,
    messages: [userMessage(`You are a code explainer. ${levelGuide[level as keyof typeof levelGuide] ?? levelGuide.intermediate}

${focusGuide[focus as keyof typeof focusGuide] ?? focusGuide.overview}

## Code
\`\`\`
${code}
\`\`\`

Structure your explanation clearly with headers. Use examples where helpful.`)],
  };
}

function buildOptimizeCode({ code, goal = 'all', constraints }: PromptArgs) {
  const goals = {
    all:         'performance, readability, and maintainability',
    performance: 'execution speed and algorithmic efficiency',
    readability: 'clarity, naming, and code structure',
    memory:      'memory usage and object allocation',
  };

  return {
    description: `Optimize code for ${goal}`,
    messages: [userMessage(`You are a code optimization expert. Optimize the following code for **${goals[goal as keyof typeof goals] ?? goal}**.

${constraints ? `## Constraints\n${constraints}\n` : ''}
## Instructions
- Show the optimized code
- Use inline comments to highlight key changes
- Explain the improvements made
- Quantify gains where possible (e.g. O(n²) → O(n log n))
- Note any trade-offs

## Original Code
\`\`\`
${code}
\`\`\``)],
  };
}

function buildGenerateDocs({ code, format = 'jsdoc', audience = 'developer' }: PromptArgs) {
  const formats = {
    jsdoc:     'JSDoc comments (/** @param @returns @throws @example */) for each function/class',
    docstring: 'Python-style docstrings (Google, NumPy, or reStructuredText format)',
    markdown:  'Markdown documentation file with Usage, API Reference, and Examples sections',
    openapi:   'OpenAPI 3.0 YAML specification for API endpoints',
  };

  return {
    description: `Generate ${format} documentation`,
    messages: [userMessage(`You are a technical writer. Generate **${format}** documentation for the following code.

## Format Guide
${formats[format as keyof typeof formats] ?? `${format} format`}

## Target Audience
${audience === 'user' ? 'End users (non-technical). Focus on what it does, not how.' :
  audience === 'api-consumer' ? 'API consumers. Include all endpoints, params, response schemas, and example calls.' :
  'Developers who will use or maintain this code.'}

## Code
\`\`\`
${code}
\`\`\`

Be thorough. Include parameter types, return values, side effects, exceptions thrown, and usage examples.`)],
  };
}

function buildSqlHelper({ task, schema, dialect = 'sqlite' }: PromptArgs) {
  const schemaSection = schema
    ? `\n## Database Schema\n\`\`\`sql\n${schema}\n\`\`\``
    : '\n## Database\nUse the connected SQLite database (access via db_schema tool).';

  return {
    description: `SQL helper: ${task}`,
    messages: [userMessage(`You are a SQL expert specializing in **${dialect}**.

## Task
${task}
${schemaSection}

## Provide:
1. The SQL query (properly formatted)
2. Explanation of what the query does
3. Example output (if schema is available)
4. Performance notes (indexes, potential issues)
5. Alternative approaches if applicable

Format SQL with proper indentation and uppercase keywords.`)],
  };
}

function buildRefactor({ code, target, language }: PromptArgs) {
  const lang = language ? ` (${language})` : '';
  const goal = target ?? 'improve overall code quality';

  return {
    description: `Refactor code: ${goal}`,
    messages: [
      userMessage(`You are a refactoring expert${lang}. Refactor the following code to **${goal}**.

## Instructions
1. Show the refactored code
2. List each change made with a brief rationale
3. Ensure all existing behavior is preserved
4. Point out any design patterns applied
5. Note any improvements to testability

## Code to Refactor
\`\`\`${language ?? ''}
${code}
\`\`\``),
    ],
  };
}

// ─── Helper ──────────────────────────────────────────────────────────────────

function userMessage(text: string) {
  return {
    role: 'user' as const,
    content: { type: 'text' as const, text },
  };
}
