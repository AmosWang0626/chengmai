#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
./start.sh
open "http://localhost:${PORT:-8080}"
printf '\n服务已在后台运行，关闭窗口不会停止服务。\n'
read -r -p "按回车键关闭窗口…" || true
