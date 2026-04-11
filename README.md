# FrameSolver

[![CI](https://github.com/vicgor/frame-solver/actions/workflows/ci.yml/badge.svg)](https://github.com/vicgor/frame-solver/actions/workflows/ci.yml)
[![Tests: 3 examples](https://img.shields.io/badge/tests-3_examples_%C3%97_5_checks-brightgreen)](https://github.com/vicgor/frame-solver/blob/main/tests/equilibrium.test.ts)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A520-blue)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![GitHub Pages](https://img.shields.io/badge/demo-GitHub_Pages-blue?logo=github)](https://vicgor.github.io/frame-solver/)

Интерактивное веб-приложение для расчёта плоских статически неопределимых рам **методом перемещений** (Direct Stiffness Method). Ввод геометрии, задание нагрузок, построение эпюр усилий и перемещений — всё в браузере без бэкенд-вычислений.

![Эпюра изгибающих моментов — П-рама](docs/screenshot-moment.png)

## Возможности

- **Графический редактор** — узлы, стержни, опоры (заделка, шарнир, каток) на canvas
- **Нагрузки** — сосредоточенные силы, моменты, распределённые нагрузки
- **Солвер DSM** — матричный метод перемещений, решение СЛАУ Гауссом с частичным выбором
- **Эпюры M, Q, N** — изгибающие моменты, поперечные и продольные силы
- **Перемещения** — визуализация деформированной схемы (Δ)
- **Реакции опор** — с числовыми значениями на схеме (R)
- **Пошаговый протокол** — 9 шагов солвера с матрицами жёсткости, векторами нагрузок, решением СЛАУ
- **Экспорт PDF** — полный отчёт с эпюрами, матрицами и результатами (Roboto с кириллицей)
- **Импорт/экспорт JSON** — сохранение и загрузка расчётных схем ([docs/format.md](docs/format.md))
- **4 примера** — П-рама, Г-рама, неразрезная балка, комбинированная нагрузка ([examples/](examples/))
- **Тёмная тема** — переключение одной кнопкой

![Шаги расчёта и протокол солвера](docs/screenshot-steps.png)

## Стек

| Слой | Технология |
|------|-----------|
| Frontend | React 18, TypeScript, Tailwind CSS, shadcn/ui |
| Canvas | HTML5 Canvas API (2D), offscreen rendering для PDF |
| Солвер | Чистый TypeScript, без внешних math-библиотек |
| PDF | jsPDF + встроенный шрифт Roboto (кириллица) |
| Сервер | Express 5, Vite (dev), ESBuild (prod) |
| CI | GitHub Actions — сборка + тесты равновесия |

## Установка и запуск

### Требования

- [Node.js](https://nodejs.org/) ≥ 20
- npm ≥ 10

### Быстрый старт

```bash
# Клонировать репозиторий
git clone https://github.com/vicgor/frame-solver.git
cd frame-solver

# Установить зависимости
npm install

# Запустить в режиме разработки
npm run dev
```

Приложение будет доступно по адресу **http://localhost:5000**

### Продакшн-сборка

```bash
npm run build
npm start
```

## Тестирование

```bash
npm test
```

Запускает солвер на трёх встроенных примерах и проверяет:

| Проверка | Описание |
|----------|----------|
| Solver success | Солвер завершился без ошибок |
| Equilibrium ΣF | Сумма реакций = сумма нагрузок (невязка < 1 Н) |
| Internal forces | M, Q, N непустые для всех стержней |
| Displacements | Перемещения для всех узлов |
| Reactions | Реакции только в опорных узлах |

Пример вывода:

```
═══════════════════════════════════════════
 FrameSolver CI — Equilibrium verification
═══════════════════════════════════════════

▶ portal (П-рама)
  ✓ Solver succeeded (DSI=3)
  ✓ Equilibrium OK (|ΔFx|=0.000000 N, |ΔFy|=0.000000 N)
  ✓ Internal forces: 3 elements, all non-empty
  ✓ Displacements: 4 nodes
  ✓ Reactions: 2 support nodes

▶ lframe (Г-рама)
  ✓ Solver succeeded (DSI=2)
  ✓ Equilibrium OK (|ΔFx|=0.000000 N, |ΔFy|=0.000000 N)
  ✓ Internal forces: 2 elements, all non-empty
  ✓ Displacements: 3 nodes
  ✓ Reactions: 2 support nodes

▶ continuous_beam (Балка)
  ✓ Solver succeeded (DSI=1)
  ✓ Equilibrium OK (|ΔFx|=0.000000 N, |ΔFy|=0.000000 N)
  ✓ Internal forces: 2 elements, all non-empty
  ✓ Displacements: 3 nodes
  ✓ Reactions: 3 support nodes

═══════════════════════════════════════════
RESULT: All 3 examples passed ✓
```

## Импорт / экспорт JSON

Кнопки **↑ Импорт** и **↓ Экспорт** на панели инструментов позволяют сохранять и загружать расчётные схемы в формате JSON.

- [Формат данных и JSON Schema](docs/format.md)
- [Примеры файлов для импорта](examples/)

| Файл | Задача | СН |
|------|--------|----|
| [`portal-frame.json`](examples/portal-frame.json) | П-рама, q = 20 кН/м на ригеле | 3 |
| [`l-frame.json`](examples/l-frame.json) | Г-рама, P = 30 кН посередине ригеля | 2 |
| [`continuous-beam.json`](examples/continuous-beam.json) | Балка на 3 опорах, q + P | 1 |
| [`mixed-loads.json`](examples/mixed-loads.json) | П-рама, сила + треугольная q + момент | 2 |

## Структура проекта

```
frame-solver/
├── client/src/
│   ├── components/       # React-компоненты (Canvas, Toolbar, Panels)
│   ├── lib/
│   │   ├── solver.ts     # DSM-солвер с логированием шагов
│   │   ├── store.ts      # React context + useReducer + примеры
│   │   ├── types.ts      # TypeScript-типы модели и результатов
│   │   └── pdfExport.ts  # Генерация PDF с эпюрами
│   └── pages/
├── server/               # Express API + Vite middleware
├── examples/             # Примеры JSON для импорта
├── docs/
│   ├── format.md         # Документация формата данных
│   └── frame-model.schema.json
├── tests/
│   └── equilibrium.test.ts  # CI-тесты равновесия
├── .github/workflows/
│   └── ci.yml            # GitHub Actions: сборка + тесты + Pages deploy
└── package.json
```

## Скрипты

| Команда | Описание |
|---------|----------|
| `npm run dev` | Запуск dev-сервера с HMR (порт 5000) |
| `npm run build` | Сборка клиента (Vite) + сервера (ESBuild) |
| `npm start` | Запуск продакшн-сервера |
| `npm run check` | Проверка типов TypeScript |
| `npm test` | Тесты равновесия на 3 примерах |

## Лицензия

MIT
