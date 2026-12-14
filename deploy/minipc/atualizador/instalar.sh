#!/usr/bin/env bash
# Instala (ou reinstala) a publicação automática no mini PC. Uso: sudo bash instalar.sh
# Descobre o stack que está no ar pelos rótulos do docker compose do container glaux-postgres.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode com sudo: sudo bash $0"; exit 1; }
AQUI=$(cd "$(dirname "$0")" && pwd)

REF=glaux-postgres
docker inspect "$REF" >/dev/null 2>&1 || { echo "Container $REF não encontrado. Nada foi alterado."; exit 1; }
rotulo() { docker inspect "$REF" --format "{{index .Config.Labels \"com.docker.compose.$1\"}}"; }
COMPOSE_DIR=$(rotulo project.working_dir)
PROJETO=$(rotulo project)
COMPOSE=(-p "$PROJETO")
IFS=, read -ra arquivos <<< "$(rotulo project.config_files)"
for f in "${arquivos[@]}"; do COMPOSE+=(-f "$f"); done
IFS=, read -ra envs <<< "$(rotulo project.environment_file)"
for e in "${envs[@]}"; do [ -n "$e" ] && COMPOSE+=(--env-file "$e"); done
echo "Stack no ar: projeto $PROJETO em $COMPOSE_DIR"
echo "Argumentos: ${COMPOSE[*]}"

cd "$COMPOSE_DIR"
contexto() {
  docker compose "${COMPOSE[@]}" config --format json \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"][sys.argv[1]]["build"]["context"])' "$1"
}
DESTINO_athenes=$(contexto athenes)
DESTINO_cronos=$(contexto cronos)
echo "Código do Athenes: $DESTINO_athenes"
echo "Código do Cronos:  $DESTINO_cronos"
[ -d "$DESTINO_athenes" ] && [ -d "$DESTINO_cronos" ] || { echo "Pasta de código não encontrada. Nada foi alterado."; exit 1; }

command -v git >/dev/null || apt-get install -y git
install -d -m 700 /etc/glaux-atualizador
declare -p COMPOSE_DIR COMPOSE DESTINO_athenes DESTINO_cronos > /etc/glaux-atualizador/config
# Chave pública oficial do GitHub (evita aceitar uma chave desconhecida)
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > /etc/glaux-atualizador/known_hosts
if [ ! -f /etc/glaux-atualizador/cronos_deploy_key ]; then
  ssh-keygen -q -t ed25519 -N '' -C glaux-minipc-cronos-leitura -f /etc/glaux-atualizador/cronos_deploy_key
fi

install -m 755 "$AQUI/glaux-atualizar.sh" /usr/local/bin/glaux-atualizar
install -m 644 "$AQUI/glaux-atualizar.service" "$AQUI/glaux-atualizar.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now glaux-atualizar.timer

# Conserto da 1ª instalação: ela subiu o Athenes pelo compose.yaml antigo do kit.
if docker inspect glauxtools-minipc-athenes >/dev/null 2>&1; then
  echo "Removendo o container errado glauxtools-minipc-athenes..."
  docker rm -f glauxtools-minipc-athenes
fi
rm -f /var/lib/glaux-atualizador/athenes.publicado

echo
echo "CHAVE_CRONOS_INICIO"
cat /etc/glaux-atualizador/cronos_deploy_key.pub
echo "CHAVE_CRONOS_FIM"
echo
echo "Publicando agora (o Athenes leva alguns minutos para reconstruir)..."
systemctl start glaux-atualizar.service || true
journalctl -u glaux-atualizar.service --since "-15 min" --no-pager -o cat | tail -n 25
echo
docker ps --format '{{.Names}}  {{.Status}}' | grep -E 'glaux' || true
curl -s -o /dev/null -w "athenes /privacidade.html: %{http_code}\n" -H Host:athenes.glauxtools.online http://127.0.0.1:3301/privacidade.html || true
