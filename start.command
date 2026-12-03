#!/bin/zsh
# 双击这个文件，就能在本机开一间「小狐狸围棋」家庭棋室。
cd "$(dirname "$0")" || exit 1
exec python3 server.py --host 0.0.0.0 --port 8765
