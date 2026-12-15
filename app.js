const storageKey = 'po-planu.tasks.v1';
const form = document.querySelector('form');
const titleInput = document.querySelector('#title');
const list = document.querySelector('ul');
const template = document.querySelector('template');
const filters = document.querySelectorAll('[data-filter]');
const empty = document.querySelector('#empty');
const warning = document.querySelector('#warning');
const progress = document.querySelector('progress');
let filter = 'all';
let canSave = true;
let tasks = loadTasks();

function showWarning(message) {
  warning.textContent = message;
  warning.hidden = false;
}

function loadTasks() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(data) || !data.every(task =>
      typeof task?.title === 'string' && typeof task.done === 'boolean'
    )) throw new Error('Invalid task list');
    return data;
  } catch {
    canSave = false;
    showWarning('Не удалось загрузить список. Новые задачи будут доступны до перезагрузки страницы.');
    return [];
  }
}

function saveAndRender() {
  if (canSave) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tasks));
      warning.hidden = true;
    } catch {
      showWarning('Не удалось сохранить изменения. При перезагрузке они могут потеряться.');
    }
  }
  render();
}

function createRow(task) {
  const row = template.content.firstElementChild.cloneNode(true);
  const checkbox = row.querySelector('input');
  const remove = row.querySelector('button');
  row.querySelector('span').textContent = task.title;
  checkbox.checked = task.done;
  checkbox.addEventListener('change', () => toggleTask(task, checkbox.checked));
  remove.setAttribute('aria-label', 'Удалить задачу «' + task.title + '»');
  remove.addEventListener('click', () => {
    tasks = tasks.filter(item => item !== task);
    saveAndRender();
  });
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
  tasks.unshift({ title, done: false });
  if (filter === 'done') filter = 'all';
  titleInput.value = '';
  saveAndRender();
  titleInput.focus();
});

for (const button of filters) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    render();
  });
}

const today = new Date();
const time = document.querySelector('time');
time.textContent = today.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
render();

function toggleTask(task, checked) {
  task.done = checked;
  saveAndRender();
}
