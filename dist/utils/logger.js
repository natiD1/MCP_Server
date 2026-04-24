const ts = () => new Date().toISOString();
export const logger = {
    info: (msg, ...a) => process.stderr.write(`[${ts()}] INFO  ${msg}${a.length ? ' ' + a.map(x => JSON.stringify(x)).join(' ') : ''}\n`),
    warn: (msg, ...a) => process.stderr.write(`[${ts()}] WARN  ${msg}${a.length ? ' ' + a.map(x => JSON.stringify(x)).join(' ') : ''}\n`),
    error: (msg, ...a) => process.stderr.write(`[${ts()}] ERROR ${msg}${a.length ? ' ' + a.map(x => JSON.stringify(x)).join(' ') : ''}\n`),
    debug: (msg, ...a) => process.stderr.write(`[${ts()}] DEBUG ${msg}${a.length ? ' ' + a.map(x => JSON.stringify(x)).join(' ') : ''}\n`),
};
//# sourceMappingURL=logger.js.map