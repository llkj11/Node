#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install Node 18+ first."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required. Install npm first."
  exit 1
fi

echo "[node-agent] installing dependencies..."
npm install

echo "[node-agent] building..."
npm run build

BIN_DIR="${HOME}/.local/bin"
mkdir -p "$BIN_DIR"

cat > "${BIN_DIR}/node-agent" <<EOF
#!/usr/bin/env bash
exec node "${ROOT}/dist/cli.js" "\$@"
EOF

chmod +x "${BIN_DIR}/node-agent"

echo "[node-agent] installed CLI: ${BIN_DIR}/node-agent"
echo "[node-agent] ensure ${BIN_DIR} is in your PATH"

echo "[node-agent] installing gateway daemon..."
node "${ROOT}/dist/cli.js" gateway install
