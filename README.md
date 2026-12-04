# Ривер

Техасский холдем на виртуальные фишки.

GitHub Pages публикует папку `docs` из ветки `main`. Для обновления браузерной сборки выполните `npm run build` и скопируйте `dist/index.html`, `dist/game.js` и `dist/.nojekyll` в `docs`.

Для сетевых столов нужен отдельный HTTPS-сервер с Node.js 24 и постоянным диском. Выполните сборку с `RIVER_API_ORIGIN`, затем запустите `npm start` на сервере с `RIVER_PAGES_URL=https://cushy-92.github.io`. Путь к SQLite задаётся через `RIVER_DB_PATH`.
