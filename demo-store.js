// GitHub Pages serves static files only. The demo keeps the same UI contract.
document.querySelector('#storage').textContent = 'Демо · данные в браузере';
const database = new Promise((resolve, reject) => {
  const open = indexedDB.open('po-planu-demo', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true });
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

export async function request(path = '', method = 'GET', data) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tasks', method === 'GET' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('tasks');
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
    if (method === 'GET') {
      const read = store.getAll();
      read.onsuccess = () => { result = read.result.reverse(); };
    } else if (method === 'POST') {
      const task = { done: false, ...data };
      const add = store.add(task);
      add.onsuccess = () => { result = { ...task, id: add.result }; };
    } else {
      const id = Number(path.slice(1));
      const read = store.get(id);
      read.onsuccess = () => {
        if (!read.result) return reject(new Error('404'));
        if (method === 'DELETE') store.delete(id);
        else {
          result = { ...read.result, ...data };
          store.put(result);
        }
      };
    }
  });
}
