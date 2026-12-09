#!/usr/bin/env bash
# Atualização automática do mini PC: a cada execução (timer do systemd, a cada 5 min) compara o
# main do GitHub com o último commit publicado e, se mudou, atualiza o código usado pelo stack que
# está no ar e reconstrói só aquele serviço. Banco, auth, gateway e túnel não são tocados.
# Roda como root. Configuração gerada pelo instalar.sh. Logs: journalctl -u glaux-atualizar
set -uo pipefail

# shellcheck source=/dev/null
. /etc/glaux-atualizador/config   # COMPOSE_DIR, COMPOSE (argumentos), DESTINO_athenes, DESTINO_cronos
BASE=/var/lib/glaux-atualizador
mkdir -p "$BASE"
exec 9>/run/glaux-atualizador.lock
flock -n 9 || exit 0

# O Cronos é privado: lê com a chave de leitura (deploy key) do próprio mini PC.
export GIT_SSH_COMMAND="ssh -i /etc/glaux-atualizador/cronos_deploy_key -o IdentitiesOnly=yes -o UserKnownHostsFile=/etc/glaux-atualizador/known_hosts -o StrictHostKeyChecking=yes"

atualizar() {
  local app=$1 url=$2 var="DESTINO_$1"
  local destino=${!var} clone="$BASE/$1" estado="$BASE/$1.publicado" novo dono
  dono=$(stat -c %U "$destino")
  if [ ! -d "$clone/.git" ]; then
    git clone --quiet --branch main "$url" "$clone" || { echo "$app: não consegui clonar $url"; return 1; }
  fi
  git -C "$clone" fetch --quiet origin main || { echo "$app: não consegui buscar o GitHub"; return 1; }
  novo=$(git -C "$clone" rev-parse origin/main)
  [ "$novo" = "$(cat "$estado" 2>/dev/null)" ] && return 0

  echo "$app: publicando $(git -C "$clone" log --oneline -1 "$novo") em $destino"
  if [ -d "$destino/.git" ]; then
    # Pasta do stack é um clone: avança só por fast-forward, a partir da cópia local (sem senha).
    if [ "$(runuser -u "$dono" -- git -c safe.directory='*' -C "$destino" rev-parse HEAD)" != "$novo" ]; then
      runuser -u "$dono" -- git -c safe.directory='*' -C "$destino" fetch --quiet "$clone" refs/remotes/origin/main \
        && runuser -u "$dono" -- git -c safe.directory='*' -C "$destino" merge --ff-only --quiet FETCH_HEAD \
        || { echo "$app: $destino não avançou (alterações locais ou histórico diferente)"; return 1; }
    fi
  else
    # Cópia simples: só sobrescreve arquivos (nada é apagado), com o dono original.
    git -C "$clone" archive "$novo" | runuser -u "$dono" -- tar -x -C "$destino" \
      || { echo "$app: falha ao copiar os arquivos"; return 1; }
  fi
  # Guarda o commit mesmo se a reconstrução falhar: não repete a cada 5 min, tenta de novo no próximo commit.
  echo "$novo" > "$estado"
  if (cd "$COMPOSE_DIR" && docker compose "${COMPOSE[@]}" up -d --build --no-deps --wait "$app"); then
    echo "$app: publicado"
  else
    echo "$app: FALHOU ao reconstruir $novo. Veja: docker logs glaux-$app"; return 1
  fi
}

rc=0
atualizar athenes https://github.com/glauxtools/Athenes.git || rc=1
atualizar cronos git@github.com:glauxtools/Cronos.git || rc=1
exit $rc
