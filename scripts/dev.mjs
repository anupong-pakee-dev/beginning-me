// Runs the API and the web dev server together (works on Windows, macOS and Linux).
import { spawn } from 'node:child_process';

const procs = ['server', 'web'].map((ws) =>
  spawn('npm', ['run', 'dev', '--workspace', ws], { stdio: 'inherit', shell: true }),
);
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => code && process.exit(code)));
