#!/bin/zsh
cd /Users/bertil-pc/Documents/compassion-mqv-app
npm start &
task_pid=$!
sleep 2
open http://127.0.0.1:4173
wait $task_pid
