import fs from "node:fs";
import path from "node:path";

export class Logger {
  private readonly filePath: string;

  constructor(logsDir: string) {
    fs.mkdirSync(logsDir, { recursive: true });
    const today = new Date().toISOString().slice(0, 10);
    this.filePath = path.join(logsDir, `run_${today}.log`);
  }

  private write(level: string, message: string): void {
    const line = `[${new Date().toISOString()}] [${level}] ${message}`;
    console.log(line);
    fs.appendFileSync(this.filePath, line + "\n", "utf-8");
  }

  info(message: string): void {
    this.write("INFO", message);
  }

  warn(message: string): void {
    this.write("WARN", message);
  }

  critical(message: string): void {
    this.write("CRITICAL", message);
  }
}
