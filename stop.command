#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
./start.sh stop
printf '\n服务已停止。\n'
read -r -p "按回车键关闭窗口…" || true
