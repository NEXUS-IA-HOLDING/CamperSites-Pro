#!/usr/bin/env bash
set -euo pipefail

# Instalador idempotente del perfil Optimizador Camper v2 para Hermes en VPS
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
PROFILE_DIR="${HOME}/.hermes/profiles/OptimizadorCamper"
CRON_DIR="${PROFILE_DIR}/cron"
SKILLS_SRC="${REPO_ROOT}/docs/agents/optimizador-camper-skills.md"
WATCHDOG_SRC="${SCRIPT_DIR}/watchdog_campersites.py"
WATCHDOG_DST="${CRON_DIR}/watchdog_campersites.py"
PAYPAL_SRC="${SCRIPT_DIR}/paypal_pro_activator.py"
PAYPAL_DST="${CRON_DIR}/paypal_pro_activator.py"
WEBHOOK_SRC="${SCRIPT_DIR}/paypal_webhook_server.py"
WEBHOOK_DST="${CRON_DIR}/paypal_webhook_server.py"
ENV_EXAMPLE="${PROFILE_DIR}/.env.example"
ENV_FILE="${PROFILE_DIR}/.env"

echo "==> Creando estructura de perfil en ${PROFILE_DIR}"
mkdir -p "${PROFILE_DIR}/skills" "${PROFILE_DIR}/plugins" "${CRON_DIR}" "${PROFILE_DIR}/memories"

if [[ ! -f "${SKILLS_SRC}" ]]; then
  echo "ERROR: No se encuentra ${SKILLS_SRC}" >&2
  exit 1
fi
if [[ ! -f "${WATCHDOG_SRC}" ]]; then
  echo "ERROR: No se encuentra ${WATCHDOG_SRC}" >&2
  exit 1
fi
if [[ ! -f "${PAYPAL_SRC}" ]]; then
  echo "ERROR: No se encuentra ${PAYPAL_SRC}" >&2
  exit 1
fi
if [[ ! -f "${WEBHOOK_SRC}" ]]; then
  echo "ERROR: No se encuentra ${WEBHOOK_SRC}" >&2
  exit 1
fi

echo "==> Copiando skills.md v2.0, watchdog_campersites.py, paypal_pro_activator.py y paypal_webhook_server.py"
cp "${SKILLS_SRC}" "${PROFILE_DIR}/skills.md"
cp "${WATCHDOG_SRC}" "${WATCHDOG_DST}"
cp "${PAYPAL_SRC}" "${PAYPAL_DST}"
cp "${WEBHOOK_SRC}" "${WEBHOOK_DST}"
chmod +x "${WATCHDOG_DST}" "${PAYPAL_DST}" "${WEBHOOK_DST}"

echo "==> Generando plantilla .env.example (sin secretos)"
cat > "${ENV_EXAMPLE}" << 'EOF'
# Copia este archivo a .env y rellena solo los valores necesarios (nunca commitear .env)
SUPABASE_URL=
SUPABASE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
PAYPAL_CLIENT_ID=
PAYPAL_CLIENT_SECRET=
PAYPAL_WEBHOOK_ID=
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
GITHUB_TOKEN=
EOF

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "NOTA: Crea ${ENV_FILE} desde ${ENV_EXAMPLE} para activar alertas Telegram y auditoría Supabase."
fi

echo "==> Instalando entradas idempotentes en crontab"
MARKER_BEGIN="# BEGIN CAMPER_OPTIMIZADOR_V2"
MARKER_END="# END CAMPER_OPTIMIZADOR_V2"
EXISTING_CRON="$(crontab -l 2>/dev/null || true)"
CLEAN_CRON="$(printf '%s\n' "${EXISTING_CRON}" | sed "/${MARKER_BEGIN}/,/${MARKER_END}/d")"

NEW_CRON_BLOCK="${MARKER_BEGIN}
0 8 * * * [ -f ${ENV_FILE} ] && set -a && . ${ENV_FILE} && set +a; /usr/bin/env python3 ${WATCHDOG_DST} --mode watchdog >> ${CRON_DIR}/watchdog.log 2>&1
0 14 * * 0 [ -f ${ENV_FILE} ] && set -a && . ${ENV_FILE} && set +a; /usr/bin/env python3 ${WATCHDOG_DST} --mode geo-audit >> ${CRON_DIR}/geo_audit.log 2>&1
*/5 * * * * [ -f ${ENV_FILE} ] && set -a && . ${ENV_FILE} && set +a; /usr/bin/env python3 ${PAYPAL_DST} --retry-pending >> ${CRON_DIR}/paypal_sync.log 2>&1
${MARKER_END}"

printf '%s\n%s\n' "${CLEAN_CRON}" "${NEW_CRON_BLOCK}" | sed '/^[[:space:]]*$/N;/^\n$/D' | crontab -

echo "==> Estado real de herramientas en VPS"
python3 --version || echo "python3: NO DISPONIBLE"
command -v git >/dev/null && git --version || echo "git: NO DISPONIBLE"
command -v gh >/dev/null && gh --version | head -n 1 || echo "gh: NO DISPONIBLE"

echo "==> Ejecutando self-test local"
python3 "${WATCHDOG_DST}" --self-test
python3 "${PAYPAL_DST}" --self-test
python3 "${WEBHOOK_DST}" --self-test

echo "==> Comprobación inicial watchdog (--dry-run)"
python3 "${WATCHDOG_DST}" --mode watchdog --dry-run || true

echo "==> Crontab activo"
crontab -l | sed -n "/${MARKER_BEGIN}/,/${MARKER_END}/p"

echo "==> Perfil Optimizador Camper v2 instalado en ${PROFILE_DIR}"
