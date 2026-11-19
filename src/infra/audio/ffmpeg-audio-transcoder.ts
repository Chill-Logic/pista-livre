import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AudioTranscoder } from "@/core/ports/audio-transcoder.port";

const TIMEOUT_MS = 60_000;

/** Runs a command: its exit code, or "missing" when it is not installed. */
function run(cmd: string, args: string[]): Promise<number | "missing"> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4000) stderr += String(chunk);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
    child.on("error", () => {
      clearTimeout(timer);
      resolve("missing");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) console.warn(`[ffmpeg] saiu com ${code}: ${stderr.slice(-500)}`);
      resolve(code ?? -1);
    });
  });
}

/**
 * MP3 through the system ffmpeg (installed in the Docker image). Temp files
 * instead of pipes: an .m4a with its index at the end can't be read from a
 * pipe. Mono, 64 kbps, 44.1 kHz — voice notes, small files.
 */
export class FfmpegAudioTranscoder implements AudioTranscoder {
  private missing = false;

  async toMp3(input: { body: Buffer; filename: string }): Promise<Buffer | null> {
    if (this.missing) return null;
    const dir = await mkdtemp(path.join(tmpdir(), "audio-"));
    const ext = path.extname(input.filename).toLowerCase() || ".bin";
    const source = path.join(dir, `in${ext}`);
    const target = path.join(dir, "out.mp3");
    try {
      await writeFile(source, input.body);
      const code = await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", source,
        "-vn", "-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "64k",
        target,
      ]);
      if (code === "missing") {
        this.missing = true;
        console.warn("[ffmpeg] não encontrado: áudio fica no formato original");
        return null;
      }
      if (code !== 0) return null;
      return await readFile(target);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
