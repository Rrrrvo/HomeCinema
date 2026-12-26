# Домашний кинотеатр

Совместный просмотр фильма в 3D-зале прямо в браузере. Ведущий запускает программу и отправляет ссылку, зрители открывают её в Chrome или Edge: ставить им ничего не нужно. Видео идёт напрямую от ведущего к зрителям. Есть голосовой чат, очередь серий, трейлеры перед фильмом, пять залов на выбор, внешность персонажей и стикеры.

**Скачать:** `HomeCinema.exe` в разделе [Releases](https://github.com/Rrrrvo/HomeCinema/releases/latest). Нужна Windows 10 или 11 (64-бит). Программа сама предлагает обновиться, когда выходит новая версия.

Инструкция: [ПРОЧТИ.md](ПРОЧТИ.md).

## Запуск из исходников

1. Установите Node.js и выполните `npm install`.
2. Для MKV и субтитров положите `ffmpeg.exe` и `ffprobe.exe` в папку `ffmpeg`, а `cloudflared.exe` в папку `cloudflared`. В репозиторий они не входят.
3. Запустите `start.bat`. Файл exe собирает `build\build.bat`.

## 3D-модели

Зал и персонажи построены скриптами из папки `art` в Blender 5.3, там же заранее просчитывается свет. Готовые файлы лежат в `public/models`. Чтобы изменить модели, поправьте скрипт и запустите `art/build.sh`.

## Чужие программы в составе exe

- [FFmpeg](https://ffmpeg.org), сборка essentials 9.1 от [gyan.dev](https://github.com/GyanD/codexffmpeg), лицензия GPLv3. Исходный код: <https://github.com/FFmpeg/FFmpeg>.
- [cloudflared](https://github.com/cloudflare/cloudflared), Apache 2.0.
- [Node.js](https://nodejs.org), [three.js](https://threejs.org) и [ws](https://github.com/websockets/ws), лицензия MIT.
