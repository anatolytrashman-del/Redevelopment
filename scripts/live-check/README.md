# Живая проверка прод-сайтов

Скрипт обходит `checks.yml` и сверяет публичные ответы redevelopment.pro, officelist.pro и malllist.pro. В конце одна строка `PASS n / FAIL m` и таблица: URL, что ждали, что пришло, сколько было прыжков, итог.

Запуск локально из корня репозитория:

```bash
node scripts/live-check/run.mjs
```

Нужен Node 20. Зависимости ставить не нужно. Рядом появится `live-check-report.md` — это тот же отчёт, который Actions кладёт в шаг и в артефакт. Код выхода 1, если есть хотя бы один обычный сбой.

Чужой стенд (подмена origin, несколько пар через запятую):

```bash
node scripts/live-check/run.mjs --base=https://redevelopment.pro=https://preview.example
```

В Actions то же поле называется `base` у ручного запуска `Live check`.

Расписание (06:30 UTC) и событие `deployment_status` (успешный Production, затем пауза 60 секунд, чтобы алиасы улеглись) GitHub запускает с ветки по умолчанию. Ручной запуск можно сделать с любой ветки, где уже есть этот файл.

## Как читать результат

- `PASS` — пункт сошёлся.
- `FAIL` — расхождение. Прогон красный.
- `OPTIONAL` — пункт помечен `optional_until_deployed: true` и ещё не сошёлся. Он есть в таблице, но код выхода не меняет. Так помечают адрес, которого на проде ещё нет.
- Ответ **410** на любом шаге — всегда `FAIL`, даже у необязательного пункта.
- Колонка `hops` — сколько ответов 3xx было до конечной страницы. Для редиректа по умолчанию ждали ровно один, и страница за ним — 200.

## Как добавить проверку

Новый пункт — в конец списка `checks` в `checks.yml`. Отступ — два пробела, без табов.

Страница:

```yaml
  - id: bc-port
    kind: page
    url: https://officelist.pro/minsk/bc/port
    status: 200
    contains:
      - Бизнес-центр «Порт»
    not_contains:
      - text: Загружаем каталог
        in: main
    canonical: https://officelist.pro/minsk/bc/port
```

`status`: 200, 301, 308 или 404. `contains` и `not_contains` ищут подстроку в ответе. `in: main` ограничивает поиск тегом `<main>`. Если в строке есть двоеточие (`Sitemap: https://…`), возьмите её в кавычки — иначе это прочитается как ключ. `canonical` — абсолютный URL; относительный `href` в HTML считается от адреса страницы.

Редирект. `location` — абсолютный адрес после разрешения заголовка `Location` (корень пишите со слэшем: `https://officelist.pro/`). По умолчанию скрипт идёт по цепочке и ждёт ровно один прыжок на 200. Другое число прыжков — поле `hops`. Не идти дальше первого ответа — `follow: false`.

```yaml
  - id: old-bc-port
    kind: page
    url: https://redevelopment.pro/minsk/bc/port
    status: 308
    location: https://officelist.pro/minsk/bc/port
```

Карта сайта. `present` должен встретиться в `<loc>` буквально, `absent` — не должен.

```yaml
  - id: offices-sitemap
    kind: sitemap
    url: https://officelist.pro/sitemap.xml
    present:
      - https://officelist.pro/
    absent:
      - https://malllist.pro/minsk/analytics/torgovye/arenda
```

Пока адрес не выложен, добавьте `optional_until_deployed: true`. Когда он станет постоянным, флаг уберите — иначе тихий сбой так и останется жёлтым.
