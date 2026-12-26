#!/bin/sh
# Пересобирает модели и свет в public/models. Нужна видеокарта NVIDIA, идёт несколько минут.
# Запуск из Git Bash: BLENDER="/e/Steam/steamapps/common/Blender/blender.exe" sh art/build.sh
set -e
cd "$(dirname "$0")"
OUT="${OUT:-out}"; SAMPLES="${SAMPLES:-420}"; SIZE="${SIZE:-2048}"
run() { "${BLENDER:-blender}" --background --factory-startup --python-exit-code 1 --python "$@"; }
run avatar.py -- "$OUT"
run hall.py -- "$OUT" build
for what in "screen room" "house room" "screen seats" "house seats"; do run hall.py -- "$OUT" bake $what "$SAMPLES" "$SIZE"; done
run denoise.py -- "$OUT"
# Остальные залы: открытое небо, космос, гостиная
for hall in open space home; do
  export HALL=$hall
  run hall.py -- "$OUT/$hall" build
  for what in "screen room" "house room" "screen seats" "house seats"; do run hall.py -- "$OUT/$hall" bake $what "$SAMPLES" "$SIZE"; done
  run denoise.py -- "$OUT/$hall"
done
unset HALL
run pack.py -- "$OUT"
