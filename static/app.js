import { request } from './store.js';

const $ = selector => document.querySelector(selector);
const form = $('#create');
const editor = $('#edit');
const list = $('ul');
const warning = $('#warning');
const toast = $('#toast');
const priorities = ['Приоритет', 'Низкий', 'Средний', 'Высокий'];
const colors = ['', '#4592ef', '#eba030', '#f05a6a'];
const icons = {
  all: 'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
  today: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-12 5h6',
  future: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 6v6l4 2',
  done: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 12l3 3 6-6',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  edit: 'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 13q0 2 2 2h8q2 0 2-2l1-13M10 10v7m4-7v7',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

const iso = day => day.toLocaleDateString('sv-SE');
const pretty = day => new Date(day + 'T12:00').toLocaleDateString('ru-RU', {
  day: 'numeric', month: 'long', year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
});
let today = iso(new Date());
let month = new Date(today.slice(0, 7) + '-01T12:00');
let filter = 'all';
let tasks = [];
let busy = false;
let loaded = false;
let editing;
let undoTimer;

const sections = {
  all: ['Все задачи', () => true],
  today: ['Сегодня', t => !t.done && t.due === today],
  future: ['Предстоящие', t => !t.done && t.due > today],
  done: ['Выполненные', t => t.done],
};

async function run(action) {
  if (busy) return;
  busy = true;
  form.querySelector('button').disabled = true;
  list.setAttribute('aria-busy', 'true');
  warning.hidden = true;
  $('#edit p').textContent = '';
  try {
    await action();
  } catch (error) {
    const message = error.message === '404' ? 'Задача уже удалена.'
      : error.message === '422' ? 'Проверьте название, срок и приоритет.'
      : 'Не удалось обновить задачи. Проверьте соединение и доступ к хранилищу.';
    if ($('dialog').open) $('#edit p').textContent = message;
    else {
      $('#warning span').textContent = message;
      warning.hidden = false;
    }
    if (!loaded) $('#summary').textContent = 'Нет связи';
  } finally {
    busy = false;
    form.querySelector('button').disabled = !loaded;
    list.setAttribute('aria-busy', 'false');
    if (loaded) render();
  }
}

function load() {
  run(async () => {
    tasks = await request();
    loaded = true;
  });
}

function readFields(source) {
  const title = source.querySelector('input').value.trim();
  if (!title) {
    source.querySelector('input').value = '';
    source.reportValidity();
    return;
  }
  return { title, priority: Number(source.elements.priority.value), due: source.elements.due.value || null };
}

function selectDate(day = '') {
  form.elements.due.value = day;
  $('.date span').textContent = day ? pretty(day) : 'Срок';
}

function showSection(key) {
  filter = key;
  selectDate(key === 'today' ? today : sections[key] ? '' : key);
  render();
}

function offerUndo({ id, ...task }) {
  clearTimeout(undoTimer);
  toast.hidden = false;
  undoTimer = setTimeout(() => { toast.hidden = true; }, 8000);
  $('#toast button').onclick = () => run(async () => {
    tasks.unshift(await request('', 'POST', task));
    toast.hidden = true;
    filter = 'all';
  });
}

function rowFor(task) {
  const row = $('template').content.firstElementChild.cloneNode(true);
  const check = row.querySelector('input');
  const edit = row.querySelector('.edit');
  const remove = row.querySelector('.delete');
  const tags = row.querySelector('.tags');
  row.querySelector('.info span').textContent = task.title;
  if (task.due) {
    const label = document.createElement('span');
    label.innerHTML = icon('today');
    label.append(task.due === today ? 'Сегодня' : pretty(task.due));
    if (!task.done && task.due < today) {
      label.className = 'late';
      label.append(' · Просрочено');
    }
    tags.append(label);
  }
  if (task.priority) {
    const label = document.createElement('span');
    label.className = 'priority';
    label.style.setProperty('--dot', colors[task.priority]);
    label.textContent = priorities[task.priority];
    tags.append(label);
  }
  check.checked = task.done;
  check.setAttribute('aria-label', task.title);
  check.onchange = () => {
    const done = check.checked;
    check.checked = task.done;
    run(async () => Object.assign(task, await request('/' + task.id, 'PATCH', { done })));
  };
  edit.innerHTML = icon('edit');
  edit.setAttribute('aria-label', 'Изменить ' + task.title);
  edit.onclick = () => {
    editing = task;
    $('#edit p').textContent = '';
    for (const key of ['title', 'due', 'priority']) editor.elements[key].value = task[key] ?? '';
    $('dialog').showModal();
  };
  remove.innerHTML = icon('trash');
  remove.setAttribute('aria-label', 'Удалить ' + task.title);
  remove.onclick = () => run(async () => {
    await request('/' + task.id, 'DELETE');
    tasks = tasks.filter(t => t !== task);
    offerUndo(task);
  });
  return row;
}

function renderCalendar() {
  $('.month b').textContent = month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  const days = $('.days');
  days.innerHTML = 'Пн Вт Ср Чт Пт Сб Вс'.split(' ').map(d => '<span>' + d + '</span>').join('');
  const marked = new Set(tasks.filter(t => !t.done).map(t => t.due));
  for (let d = new Date(month); d.getMonth() === month.getMonth(); d.setDate(d.getDate() + 1)) {
    const key = iso(d);
    const button = document.createElement('button');
    button.textContent = d.getDate();
    button.setAttribute('aria-label', pretty(key));
    button.setAttribute('aria-pressed', String(filter === key));
    if (d.getDate() === 1) button.style.gridColumnStart = d.getDay() || 7;
    button.classList.toggle('today', key === today);
    button.classList.toggle('marked', marked.has(key));
    button.onclick = () => showSection(filter === key ? 'all' : key);
    days.append(button);
  }
}

function render() {
  const done = tasks.filter(t => t.done).length;
  $('time').textContent = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  $('h1').textContent = sections[filter]?.[0] ?? pretty(filter);
  $('#summary').textContent = `Выполнено ${done} из ${tasks.length}`;
  $('progress').max = tasks.length || 1;
  $('progress').value = done;
  for (const button of document.querySelectorAll('nav button')) {
    const key = button.dataset.key;
    button.setAttribute('aria-pressed', String(key === filter));
    button.querySelector('span').textContent = tasks.filter(sections[key][1]).length;
  }
  renderCalendar();
  const items = tasks.filter(sections[filter]?.[1] ?? (t => t.due === filter));
  if ($('#sort').value === 'due') items.sort((a,b) => (a.due || 'z').localeCompare(b.due || 'z'));
  if ($('#sort').value === 'priority') items.sort((a,b) => b.priority - a.priority);
  const focus = document.activeElement;
  const index = Array.from(list.children).indexOf(focus?.closest('li'));
  list.replaceChildren(...items.map(rowFor));
  if (index >= 0) {
    const row = list.children[index] ?? list.lastElementChild;
    const target = row?.querySelector(focus.className ? '.' + focus.className : 'input') ?? $('#title');
    target.focus({ preventScroll: true });
  }
  $('#empty').hidden = items.length > 0;
  $('#empty h3').textContent = filter === 'done' ? 'Выполненных задач пока нет' : 'Здесь пока нет задач';
  $('#empty p').textContent = filter === 'done' ? 'Отметьте задачу галочкой' : 'Добавьте задачу в поле выше';
}

for (const [key, [title]] of Object.entries(sections)) {
  const button = document.createElement('button');
  button.innerHTML = icon(key) + title + '<span></span>';
  button.dataset.key = key;
  button.onclick = () => showSection(key);
  $('nav').append(button);
}
for (const select of document.querySelectorAll('[name=priority]')) {
  priorities.forEach((text, i) => select.add(new Option(text, i)));
}

form.onsubmit = event => {
  event.preventDefault();
  const data = readFields(form);
  if (!data || !loaded) return;
  run(async () => {
    const task = await request('', 'POST', data);
    tasks.unshift(task);
    if (!(sections[filter]?.[1] ?? (t => t.due === filter))(task)) filter = 'all';
    if ($('#title').value.trim() === task.title) {
      form.reset();
      selectDate(filter === 'today' ? today : sections[filter] ? '' : filter);
    }
    $('#title').focus();
  });
};
editor.onsubmit = event => {
  event.preventDefault();
  const data = readFields(editor);
  if (!data) return;
  run(async () => {
    Object.assign(editing, await request('/' + editing.id, 'PUT', data));
    $('dialog').close();
  });
};
$('#edit button').onclick = () => $('dialog').close();
form.elements.due.onchange = event => selectDate(event.target.value);
$('#sort').onchange = render;
$('#warning button').onclick = load;
for (const offset of [-1, 1]) {
  $(offset < 0 ? '#prev' : '#next').onclick = () => {
    month.setMonth(month.getMonth() + offset);
    renderCalendar();
  };
}
function setTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  $('#theme').setAttribute('aria-pressed', String(dark));
}
$('#theme').innerHTML = icon('moon');
$('#theme').onclick = () => {
  const dark = !document.documentElement.classList.contains('dark');
  setTheme(dark);
  try { localStorage.setItem('po-planu.theme', dark ? 'dark' : 'light'); } catch {}
};
try { setTheme(localStorage.getItem('po-planu.theme') === 'dark'); } catch {}
setInterval(() => {
  const day = iso(new Date());
  if (day !== today && loaded) {
    today = day;
    render();
  }
}, 30000);
load();
