#!/usr/bin/env bash
# 서버 상태를 읽기만 한다. 아무것도 설치하거나 바꾸지 않는다.
# 결과를 다른 곳에 붙여 넣을 수 있도록 IP 주소, 사용자, 컨테이너와 폴더 이름은 출력하지 않는다.
# 사용법: bash server-check.sh  (방화벽과 SSH 설정까지 보려면 sudo bash server-check.sh)
set -uo pipefail
export LC_ALL=C

section() { printf '\n== %s\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }
yesno() { if "$@" >/dev/null 2>&1; then echo 예; else echo 아니요; fi; }

section '시스템'
# shellcheck source=/dev/null
( . /etc/os-release && echo "OS: ${PRETTY_NAME:-알 수 없음}" )
echo "커널: $(uname -r)"
echo "CPU 스레드: $(nproc), 메모리: $(free -h | awk '/^Mem:/{print $2 " 중 " $7 " 사용 가능"}')"
echo "루트 디스크: $(df -h / | awk 'NR==2{print $2 " 중 " $4 " 남음 (" $5 " 사용)"}')"
have lsblk && lsblk -dno TYPE,ROTA,SIZE | awk '$1=="disk"{print "디스크: " $3 ($2=="0" ? " SSD" : " HDD")}'
echo "켜진 시간: $(uptime -p)"
echo "재부팅 필요: $(yesno test -f /var/run/reboot-required)"

section '보안 업데이트'
if have apt-get; then
  echo "unattended-upgrades 설치: $(yesno dpkg -s unattended-upgrades)"
  echo "자동 적용 설정: $(apt-config dump APT::Periodic::Unattended-Upgrade 2>/dev/null | cut -d'"' -f2 | grep . || echo 없음)"
  echo "밀린 업데이트: $(apt-get -s -o Debug::NoLocking=true upgrade 2>/dev/null | grep -c '^Inst')개, 그중 보안: $(apt-get -s -o Debug::NoLocking=true upgrade 2>/dev/null | grep '^Inst' | grep -ci security)개"
else
  echo 'apt를 쓰지 않는 배포판'
fi

section 'SSH'
if [ "$(id -u)" -eq 0 ] && have sshd; then
  sshd -T 2>/dev/null | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin|pubkeyauthentication|maxauthtries) '
else
  echo 'sudo로 실행하면 표시합니다'
fi
keys="$(getent passwd "${SUDO_USER:-$(id -un)}" | cut -d: -f6)/.ssh/authorized_keys"
if [ -r "$keys" ]; then echo "내 계정에 등록된 SSH 키: $(grep -cE '(ssh|ecdsa|sk)-[a-z0-9@.-]+ ' "$keys")개"; else echo '내 계정에 등록된 SSH 키: 없음'; fi
echo "fail2ban 실행: $(yesno systemctl is-active fail2ban)"

section '방화벽'
if [ "$(id -u)" -eq 0 ]; then
  if have ufw; then ufw status verbose | grep -E '^(Status|Default)'; else echo 'ufw 없음'; fi
else
  echo 'sudo로 실행하면 표시합니다'
fi

section '모든 네트워크에서 받는 TCP 포트'
if have ss; then
  ss -Hltn | awk '{n=split($4,a,":"); port=a[n]; host=substr($4,1,length($4)-length(port)-1)} host=="0.0.0.0"||host=="*"||host=="[::]"{print port}' | sort -nu | paste -sd' ' | grep . || echo 없음
else
  echo 'ss 명령이 없어 확인하지 못함'
fi

section 'Docker'
if have docker; then
  docker --version
  docker compose version 2>/dev/null || echo 'Compose 플러그인 없음'
  if docker info >/dev/null 2>&1; then
    echo "루트리스: $(yesno grep rootless <(docker info -f '{{.SecurityOptions}}'))"
    echo "실행 중인 컨테이너: $(docker ps -q | wc -l)개"
    echo "모든 네트워크에 공개한 포트가 있는 컨테이너: $(docker ps --format '{{.Ports}}' | grep -cE '0\.0\.0\.0:|\[::\]:')개"
    echo "Docker 소켓을 연결한 컨테이너: $(docker ps -q | xargs -r docker inspect -f '{{range .Mounts}}{{.Source}} {{end}}' | grep -c docker.sock)개"
    echo "privileged 컨테이너: $(docker ps -q | xargs -r docker inspect -f '{{.HostConfig.Privileged}}' | grep -c true)개"
    echo "디스크 사용:"; docker system df --format '  {{.Type}} {{.Size}} (정리 가능 {{.Reclaimable}})'
  else
    echo '이 계정으로는 Docker를 볼 수 없습니다. sudo로 실행하면 표시합니다'
  fi
else
  echo '설치되지 않음'
fi

section '그 밖의 도구'
if have nvidia-smi; then nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv,noheader; else echo 'NVIDIA 드라이버 없음'; fi
echo "NVIDIA Container Toolkit: $(yesno have nvidia-ctk)"
echo "Tailscale 설치: $(yesno have tailscale), 연결: $(yesno tailscale status)"
echo "cloudflared 설치: $(yesno have cloudflared)"
echo "/srv/blog-admin 있음: $(yesno test -e /srv/blog-admin)"
printf '\n점검을 마쳤습니다. 바뀐 것은 없습니다.\n'
