// Uso: railway run ... -- node backup.mjs (depois de node build.mjs)
// Refaz a cópia de recuperação: exporta cifrado, restaura no banco CJ_DR_DATABASE_URL e compara os dois.
// Substitui o conteúdo anterior da cópia; o banco principal só é lido.
if (!process.env.CJ_DR_DATABASE_URL) throw new Error('CJ_DR_DATABASE_URL ausente.');
await import('./.build/bind-runtime.mjs');
await import('./.build/final-drill.mjs');
