// Dev direto na máquina (sem o app no Docker): só o banco fica no compose.
//
//   npm run dev:local            # sobe o banco, aplica as migrations e o dev
//   npm run dev:local -- --seed  # idem, rodando o seed (admin + exemplos) antes
//
// Por quê: com o código no disco do Windows, o `docker compose up dev` lê cada
// arquivo por uma montagem 9p (~100 ms por arquivo) e os watchers por polling
// varrem a pasta o tempo todo. Medido em 2026-11-20: o dev no Docker levava
// ~7 min para subir e 90 s na 1ª chamada; direto no Windows, ~1 min e 4,7 s.
//
// O banco é SEMPRE o do compose (localhost:5434), mesmo que o .env aponte outro
// (DEV_DATABASE_URL troca). As variáveis definidas aqui vencem o .env, porque o
// `--env-file` do Node não sobrescreve o que já está no ambiente.
import { spawnSync, spawn } from "node:child_process";
import { createConnection } from "node:net";

const PORT = process.env.PORT ?? "3000";
const DB_PORT = process.env.DB_HOST_PORT ?? "5434";

const env = {
  ...process.env,
  NODE_ENV: "development",
  PORT,
  APP_URL: `http://localhost:${PORT}`,
  DATABASE_URL:
    process.env.DEV_DATABASE_URL ??
    `postgresql://postgres:postgres@localhost:${DB_PORT}/pista_livre?schema=public`,
  // O mesmo segredo do compose: o login feito na produção local vale aqui.
  AUTH_SECRET: "brainrot-dev-secret-change-in-production-000",
  AUTH_TRUST_HOST: "true",
};

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

const portInUse = (port) =>
  new Promise((resolve) => {
    const socket = createConnection({ port: Number(port), host: "127.0.0.1" });
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });

if (await portInUse(PORT)) {
  console.error(
    `\nA porta ${PORT} já está em uso (a produção local?). Pare com \`docker compose stop production\`` +
      ` ou use outra: PORT=3001 npm run dev:local\n`,
  );
  process.exit(1);
}

run("docker", ["compose", "up", "-d", "--wait", "db"]);
run("npx", ["prisma", "migrate", "deploy"]);
run("npx", ["prisma", "generate"]);
if (process.argv.includes("--seed")) {
  run("npx", ["tsx", "--env-file-if-exists=.env", "prisma/seed.ts"]);
  run("npx", ["tsx", "--env-file-if-exists=.env", "prisma/backfill-encrypt.ts"]);
}

// `--exclude ./src/**`: o tsx só reinicia por server.ts. As rotas recarregam
// pelo próprio Next (HMR); mudou job/socket em src, reinicie à mão.
const child = spawn(
  "npx",
  ["tsx", "watch", "--clear-screen=false", "--exclude", "./src/**", "--env-file-if-exists=.env", "server.ts"],
  { stdio: "inherit", env, shell: process.platform === "win32" },
);
child.on("exit", (code) => process.exit(code ?? 0));
