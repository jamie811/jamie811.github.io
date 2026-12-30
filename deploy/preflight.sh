#!/usr/bin/env bash
# Read-only assessment. Do not run install, network connect, firewall or permission changes.
set -u
echo '=== OS / capacity ==='
if [[ -r /etc/os-release ]]; then grep -E '^(NAME|VERSION_ID)=' /etc/os-release; fi
uname -m
free -h
df -h -- .
echo '=== Docker ==='
if command -v docker >/dev/null; then
  docker version --format 'Docker server: {{.Server.Version}}' || echo 'Docker daemon unavailable'
  case "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)" in
    /var/snap/*) echo 'Docker package: snap (no-new-privileges cannot be used)' ;;
    '') echo 'Docker package: unknown (daemon not readable)' ;;
    *) echo 'Docker package: not snap' ;;
  esac
  docker compose version || echo 'Compose unavailable'
  docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}' || true
  docker network ls --format '{{.Name}}\t{{.Driver}}' || true
else
  echo 'Docker is not installed or not on PATH'
fi
echo '=== GPU ==='
if command -v nvidia-smi >/dev/null; then
  nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader || true
else
  echo 'nvidia-smi unavailable'
fi
echo '=== Local security checks (no changes) ==='
if command -v systemctl >/dev/null; then systemctl is-enabled unattended-upgrades 2>/dev/null || true; fi
echo 'Inspect actual SSH configuration, firewall, router, existing Ollama network membership and port bindings locally; redact addresses and secrets before sharing.'
