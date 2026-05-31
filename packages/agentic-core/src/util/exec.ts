import { spawn } from "node:child_process";

/**
 * spawnCapture — run a process, optionally feed stdin, capture stdout/stderr + exit code.
 * Shared by the Capability Bus tools (terminal/git).
 *
 * `shell` defaults to FALSE so discrete args are passed safely (no quoting bugs — a commit
 * message with spaces stays one arg). Pass `shell: true` only to run a raw command string
 * (the terminal tool does). Binaries like `git` resolve fine without a shell on all OSes.
 */
export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** True if the process was killed by the timeout. */
  timedOut: boolean;
}

export interface ExecOptions {
  cwd?: string;
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  shell?: boolean;
  /** Cap captured output to avoid flooding agent context. Default 1 MiB. */
  maxBytes?: number;
}

export function spawnCapture(
  bin: string,
  args: string[],
  opts: ExecOptions = {},
): Promise<ExecResult> {
  const maxBytes = opts.maxBytes ?? 1024 * 1024;
  return new Promise<ExecResult>((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      shell: opts.shell ?? false,
      signal: opts.signal,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;

    if (opts.timeoutMs) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, opts.timeoutMs);
    }

    const cap = (cur: string, chunk: Buffer): string =>
      cur.length >= maxBytes ? cur : (cur + chunk.toString()).slice(0, maxBytes);

    child.stdout.on("data", (d: Buffer) => (stdout = cap(stdout, d)));
    child.stderr.on("data", (d: Buffer) => (stderr = cap(stderr, d)));
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });

    if (opts.input !== undefined) child.stdin.write(opts.input);
    child.stdin.end();
  });
}
