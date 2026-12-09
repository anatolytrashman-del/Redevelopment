// VR-7: доска «Боты Анатолия» сама двигает карточки.
// Запускается из .github/workflows/project-board.yml (Node 20+, без зависимостей).
//
// Событие                         -> колонка Status
// issue/PR создан (PR черновик)   -> Очередь
// PR открыт не черновиком,
//   PR ready_for_review,
//   issue/PR назначен             -> В работе
// успешный Preview-деплой
//   или метка on-preview          -> На превью
// метка waits-anatoly             -> Ждёт Анатолия
// PR влит в прод-ветку            -> В проде
//
// Правила:
// - карточка не откатывается назад (вперёд по порядку колонок или на том же месте);
// - «Ждёт Анатолия» держится, пока на issue/PR висит метка waits-anatoly;
// - из «В проде» автоматика карточку не двигает;
// - issue, которую закрыл влитый PR, едет туда же, куда PR;
// - боты в описании PR не назначают issue, поэтому связь ищем ещё по «#N» в заголовке PR;
// - поля «Бот» и «Проект» скрипт не трогает.
//
// Переменные окружения:
//   ADD_TO_PROJECT_PAT  токен с правом project (classic) — обязателен, кроме DRY_RUN
//   DRY_RUN=1           только посчитать целевую колонку, на доску не писать
//   PROD_BRANCHES       прод-ветки через запятую
//   PROJECT_OWNER, PROJECT_NUMBER
//   GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REPOSITORY

import fs from 'node:fs';

const COLUMNS = ['Очередь', 'В работе', 'На превью', 'Ждёт Анатолия', 'В проде'];
const RANK = Object.fromEntries(COLUMNS.map((c, i) => [c, i]));
const WAIT = 'Ждёт Анатолия';
const PROD = 'В проде';
const WAIT_LABEL = 'waits-anatoly';
const PREVIEW_LABEL = 'on-preview'; // запасной сигнал «превью готово», если деплой не шлёт deployment_status

const env = process.env;
const DRY = env.DRY_RUN === '1' || env.DRY_RUN === 'true';
const TOKEN = env.ADD_TO_PROJECT_PAT || '';
const PROD_BRANCHES = (env.PROD_BRANCHES || 'main').split(',').map((s) => s.trim()).filter(Boolean);
const PROJECT_OWNER = env.PROJECT_OWNER || 'anatolytrashman-del';
const PROJECT_NUMBER = Number(env.PROJECT_NUMBER || 1);
const REPO_FULL = env.GITHUB_REPOSITORY || '';
const [REPO_OWNER, REPO_NAME] = REPO_FULL.split('/');

function log(msg) { console.log(msg); }
function summary(msg) {
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, msg + '\n');
}

async function gh(path, opts = {}) {
  const tok = opts.token || TOKEN || env.GITHUB_TOKEN || '';
  if (!tok) throw new Error(`REST ${path}: нет токена, пропуск`);
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${tok}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`REST ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function gql(query, variables = {}) {
  if (!TOKEN) throw new Error('GraphQL: нет токена ADD_TO_PROJECT_PAT, пропуск');
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GraphQL: ${res.status} ${JSON.stringify(body.errors || body)}`);
  return body.data;
}

const labelsOf = (x) => (x?.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
const hasWait = (x) => labelsOf(x).includes(WAIT_LABEL);

// Номера issue из заголовка PR: «#123». Номер самого PR отбрасываем.
function issueNumbersFromTitle(title, selfNumber) {
  const out = new Set();
  for (const m of String(title || '').matchAll(/#(\d+)\b/g)) {
    const n = Number(m[1]);
    if (n !== selfNumber) out.add(n);
  }
  return [...out];
}

async function getIssueOrPr(number) {
  return gh(`/repos/${REPO_OWNER}/${REPO_NAME}/issues/${number}`, { token: env.GITHUB_TOKEN || TOKEN });
}

async function linkedIssuesForPr(pr) {
  const issues = [];
  const seen = new Set([pr.number]);
  try {
    const data = await gql(
      `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){closingIssuesReferences(first:20){nodes{number}}}}}`,
      { o: REPO_OWNER, r: REPO_NAME, n: pr.number },
    );
    for (const n of data.repository.pullRequest.closingIssuesReferences.nodes) {
      if (!seen.has(n.number)) { seen.add(n.number); issues.push(n.number); }
    }
  } catch (e) {
    log(`Связанные issue через GraphQL не прочитаны: ${e.message}`);
  }
  for (const n of issueNumbersFromTitle(pr.title, pr.number)) {
    if (!seen.has(n)) { seen.add(n); issues.push(n); }
  }
  return issues;
}

// Возвращает список целей: [{ kind:'issue'|'pr', number, nodeId, target, reason, labels }]
async function decide() {
  // Ручной запуск передаёт событие через BOARD_EVENT_*: переменные GITHUB_* из GITHUB_ENV не переопределяются.
  const ev = JSON.parse(fs.readFileSync(env.BOARD_EVENT_PATH || env.GITHUB_EVENT_PATH, 'utf8'));
  const name = env.BOARD_EVENT_NAME || env.GITHUB_EVENT_NAME;
  const action = ev.action;

  if (name === 'issues') {
    const it = ev.issue;
    let target = null;
    if (action === 'opened') target = hasWait(it) ? WAIT : 'Очередь';
    else if (action === 'assigned') target = 'В работе';
    else if (action === 'labeled' && ev.label?.name === WAIT_LABEL) target = WAIT;
    else if (action === 'labeled' && ev.label?.name === PREVIEW_LABEL) target = 'На превью';
    else if (action === 'unlabeled' && ev.label?.name === WAIT_LABEL) {
      target = labelsOf(it).includes(PREVIEW_LABEL) ? 'На превью' : (it.assignees || []).length ? 'В работе' : 'Очередь';
    }
    if (!target) return [];
    return [{ kind: 'issue', number: it.number, nodeId: it.node_id, target, reason: `issues.${action}`, labels: labelsOf(it) }];
  }

  if (name === 'pull_request') {
    const pr = ev.pull_request;
    let target = null;
    if (action === 'opened' || action === 'reopened') {
      target = pr.draft ? 'Очередь' : 'В работе';
    } else if (action === 'ready_for_review') target = 'В работе';
    else if (action === 'assigned') target = 'В работе';
    else if (action === 'labeled' && ev.label?.name === WAIT_LABEL) target = WAIT;
    else if (action === 'labeled' && ev.label?.name === PREVIEW_LABEL) target = 'На превью';
    else if (action === 'unlabeled' && ev.label?.name === WAIT_LABEL) {
      target = labelsOf(pr).includes(PREVIEW_LABEL) ? 'На превью' : pr.draft ? 'Очередь' : 'В работе';
    }
    else if (action === 'closed' && pr.merged) {
      const base = pr.base?.ref;
      if (PROD_BRANCHES.includes(base)) target = PROD;
      else log(`PR #${pr.number} влит в «${base}», это не прод-ветка (${PROD_BRANCHES.join(', ')}). Колонку не меняем.`);
    }
    if (hasWait(pr) && target && RANK[target] < RANK[WAIT]) target = WAIT;
    if (!target) return [];
    const out = [{ kind: 'pr', number: pr.number, nodeId: pr.node_id, target, reason: `pull_request.${action}`, labels: labelsOf(pr) }];
    if (target === PROD || target === WAIT) {
      for (const n of await linkedIssuesForPr(pr)) {
        try {
          const is = await getIssueOrPr(n);
          if (is.pull_request) continue; // #N оказался PR
          out.push({ kind: 'issue', number: n, nodeId: is.node_id, target, reason: `связан с PR #${pr.number}`, labels: labelsOf(is) });
        } catch (e) {
          log(`#${n} не прочитан: ${e.message}`);
        }
      }
    }
    return out;
  }

  if (name === 'deployment_status') {
    const st = ev.deployment_status || {};
    const dep = ev.deployment || {};
    const environment = String(dep.environment || st.environment || '');
    if (st.state !== 'success') { log(`Деплой: state=${st.state}, пропуск.`); return []; }
    if (!/^preview/i.test(environment)) { log(`Деплой: окружение «${environment}», не Preview, пропуск.`); return []; }
    const sha = dep.sha;
    let prs = [];
    try {
      prs = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/commits/${sha}/pulls`, { token: env.GITHUB_TOKEN || TOKEN });
    } catch (e) {
      log(`PR для коммита ${sha} не найдены: ${e.message}`);
      return [];
    }
    const open = prs.filter((p) => p.state === 'open');
    if (!open.length) { log(`Для коммита ${sha} нет открытого PR, пропуск.`); return []; }
    return open.map((p) => ({
      kind: 'pr', number: p.number, nodeId: p.node_id,
      target: hasWait(p) ? WAIT : 'На превью',
      reason: `deployment_status Preview success (${environment})`, labels: labelsOf(p),
    }));
  }

  log(`Событие ${name} не обрабатывается.`);
  return [];
}

// ---------- доска ----------

let board = null;
async function loadBoard() {
  if (board) return board;
  const data = await gql(
    `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id title field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}}`,
    { o: PROJECT_OWNER, n: PROJECT_NUMBER },
  );
  const p = data.user?.projectV2;
  if (!p) throw new Error('Доска не найдена');
  const options = Object.fromEntries((p.field?.options || []).map((o) => [o.name, o.id]));
  const missing = COLUMNS.filter((c) => !options[c]);
  if (missing.length) throw new Error(`На доске нет колонок: ${missing.join(', ')}. Есть: ${Object.keys(options).join(', ')}`);
  board = { id: p.id, statusFieldId: p.field.id, options };
  return board;
}

async function findItem(contentNodeId) {
  const data = await gql(
    `query($id:ID!){node(id:$id){... on Issue{projectItems(first:20){nodes{id project{id} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}} ... on PullRequest{projectItems(first:20){nodes{id project{id} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`,
    { id: contentNodeId },
  );
  const items = data.node?.projectItems?.nodes || [];
  const it = items.find((x) => x.project.id === board.id);
  return it ? { id: it.id, status: it.fieldValueByName?.name || null } : null;
}

async function addItem(contentNodeId) {
  const data = await gql(
    `mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`,
    { p: board.id, c: contentNodeId },
  );
  return data.addProjectV2ItemById.item.id;
}

async function setStatus(itemId, column) {
  await gql(
    `mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}`,
    { p: board.id, i: itemId, f: board.statusFieldId, o: board.options[column] },
  );
}

function finalColumn(current, target) {
  if (!current) return target;
  if (current === PROD) return null; // из «В проде» не двигаем
  if (!(current in RANK)) return target; // неизвестная колонка — ставим целевую
  if (RANK[target] < RANK[current]) return null; // назад не откатываем
  if (target === current) return null;
  return target;
}

async function main() {
  const goals = await decide();
  if (!goals.length) { log('Целевой колонки нет, ничего не делаем.'); return; }
  for (const g of goals) log(`Цель: ${g.kind} #${g.number} -> «${g.target}» (${g.reason})`);
  if (DRY) { summary(goals.map((g) => `DRY_RUN: ${g.kind} #${g.number} -> «${g.target}» (${g.reason})`).join('\n')); return; }
  if (!TOKEN) throw new Error('Нет секрета ADD_TO_PROJECT_PAT');
  await loadBoard();
  for (const g of goals) {
    let item = await findItem(g.nodeId);
    if (!item) {
      const id = await addItem(g.nodeId);
      item = { id, status: null };
      log(`${g.kind} #${g.number}: добавлен на доску`);
    }
    const next = finalColumn(item.status, g.target);
    if (!next) { log(`${g.kind} #${g.number}: сейчас «${item.status}», цель «${g.target}» — без изменений`); continue; }
    await setStatus(item.id, next);
    const line = `${g.kind} #${g.number}: «${item.status ?? '—'}» -> «${next}» (${g.reason})`;
    log(line);
    summary(line);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
