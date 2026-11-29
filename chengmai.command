#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1

PORT="${PORT:-8080}"
URL="http://localhost:${PORT}"

while true; do
  clear
  cat <<'MENU'
==================== 承脉 ChengMai ====================

  1) 启动服务并打开网页
  2) 停止服务
  3) 重启服务
  4) 重新编译
  5) 重新打开网页
  6) 查看运行状态
  0) 退出面板

======================================================
MENU
  printf '请选择操作：'
  read -r choice || exit 0

  case "$choice" in
    1)
      if ./start.sh; then open "$URL"; fi
      ;;
    2)
      ./start.sh stop
      ;;
    3)
      if ./start.sh restart; then open "$URL"; fi
      ;;
    4)
      ./start.sh build
      ;;
    5)
      open "$URL"
      ;;
    6)
      ./start.sh status
      ;;
    0)
      exit 0
      ;;
    *)
      printf '\n无效选项，请重新选择。\n'
      ;;
  esac

  printf '\n按回车键返回菜单…'
  read -r _ || exit 0
done
