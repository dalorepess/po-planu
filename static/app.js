const form = document.querySelector('form');
const titleInput = document.querySelector('#title');
const list = document.querySelector('ul');
const template = document.querySelector('template');
const filters = document.querySelectorAll('[data-filter]');
const empty = document.querySelector('#empty');
const warning = document.querySelector('#warning');
const progress = document.querySelector('progress');
let filter = 'all';
let tasks = [];
let busy = false;
let loaded = false;

async function request(path = '', method = 'GET', data) {
  const response = await fetch('/api/tasks' + path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error(String(response.status));
  if (response.status !== 204) return response.json();
}

async function run(action) {
  if (busy) return;
  busy = true;
  form.querySelector('button').disabled = true;
  list.setAttribute('aria-busy', 'true');
  warning.hidden = true;
  try {
    await action();
  } catch (error) {
    warning.querySelector('span').textContent = error.message === '404'
      ? 'Задача уже удалена. Обновите список.'
      : 'Не удалось получить ответ от сервера. Проверьте соединение и обновите список.';
    warning.hidden = false;
    if (!loaded) document.querySelector('#summary').textContent = 'Нет связи';
  } finally {
    busy = false;
    form.querySelector('button').disabled = !loaded;
    list.setAttribute('aria-busy', 'false');
    if (loaded) render();
  }
}

function loadTasks() {
  return run(async () => {
    tasks = await request();
    loaded = true;
  });
}

warning.querySelector('button').addEventListener('click', loadTasks);

function createRow(task) {
  const row = template.content.firstElementChild.cloneNode(true);
  const checkbox = row.querySelector('input');
  const remove = row.querySelector('button');
  row.querySelector('span').textContent = task.title;
  checkbox.checked = task.done;
  checkbox.addEventListener('change', () => {
    const done = checkbox.checked;
    checkbox.checked = task.done;
    run(async () => {
      const updated = await request('/' + task.id, 'PATCH', { done });
      task.done = updated.done;
    });
  });
  remove.setAttribute('aria-label', 'Удалить задачу «' + task.title + '»');
  remove.addEventListener('click', () => run(async () => {
    await request('/' + task.id, 'DELETE');
    tasks = tasks.filter(item => item !== task);
  }));
  return row;
}

function render() {
  const done = tasks.filter(task => task.done).length;
  const counts = { all: tasks.length, active: tasks.length - done, done };
  document.querySelector('#summary').textContent = `Выполнено ${done} из ${tasks.length}`;
  progress.max = tasks.length || 1;
  progress.value = done;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(filter === key));
    button.querySelector('span').textContent = counts[key];
  }

  const visible = tasks.filter(task => filter === 'all' || task.done === (filter === 'done'));
  const focused = document.activeElement;
  const index = Array.from(list.children).indexOf(focused?.closest('li'));
  list.replaceChildren(...visible.map(createRow));
  if (index >= 0) {
    const row = list.children[index] ?? list.lastElementChild;
    const target = row?.querySelector(focused.localName) ?? titleInput;
    target.focus({ preventScroll: true });
  }
  empty.hidden = visible.length > 0;
  empty.querySelector('h2').textContent = {
    all: 'Пока задач нет',
    active: 'Активных задач нет',
    done: 'Выполненных задач пока нет'
  }[filter];
  empty.querySelector('p').textContent = filter === 'done'
    ? 'Отметьте задачу галочкой, и она появится здесь'
    : tasks.length ? 'Все задачи выполнены' : 'Добавьте первую задачу в поле выше';
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const title = titleInput.value.trim();
  if (!title) {
    titleInput.value = '';
    titleInput.reportValidity();
    return;
  }
  if (!loaded || busy) return;
  run(async () => {
    const task = await request('', 'POST', { title });
    tasks.unshift(task);
    if (filter === 'done') filter = 'all';
    if (titleInput.value.trim() === title) titleInput.value = '';
    titleInput.focus();
  });
});

for (const button of filters) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    if (loaded) render();
  });
}

const today = new Date();
const time = document.querySelector('time');
time.textContent = today.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
loadTasks();
