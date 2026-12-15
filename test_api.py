import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DATABASE", tmp_path / "test.sqlite3")
    with TestClient(main.app) as browser:
        yield browser


def test_task_lifecycle(client):
    assert client.get("/api/tasks").json() == []
    result = client.post("/api/tasks", json={"title": "  Собеседование  "})
    assert result.status_code == 201
    task = result.json()
    assert task["title"] == "Собеседование" and not task["done"]
    path = f"/api/tasks/{task['id']}"
    for done in (True, False):
        assert client.patch(path, json={"done": done}).json()["done"] is done
        assert client.get("/api/tasks").json() == [{**task, "done": done}]
    assert client.delete(path).status_code == 204
    assert client.delete(path).status_code == 404
    assert client.get("/api/tasks").json() == []


def test_private_lists(client):
    task = client.post("/api/tasks", json={"title": "Личная задача"}).json()
    path = f"/api/tasks/{task['id']}"
    other = TestClient(main.app)
    assert other.get("/api/tasks").json() == []
    assert other.patch(path, json={"done": True}).status_code == 404
    assert other.delete(path).status_code == 404
    assert client.get("/api/tasks").json() == [task]


@pytest.mark.parametrize("title", ["", "  ", "x" * 301, None, "a\x00b"])
def test_invalid_title(client, title):
    assert client.post("/api/tasks", json={"title": title}).status_code == 422
    assert client.get("/api/tasks").json() == []


def test_database_not_public(client):
    assert client.get("/data/tasks.sqlite3").status_code == 404
    assert client.get("/main.py").status_code == 404


def test_restart(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DATABASE", tmp_path / "restart.sqlite3")
    with TestClient(main.app) as first:
        task = first.post("/api/tasks", json={"title": "Сохранить"}).json()
        cookies = first.cookies
    with TestClient(main.app, cookies=cookies) as second:
        assert second.get("/api/tasks").json() == [task]


def test_edit(client):
    task = client.post("/api/tasks", json={"title": "Сделать"}).json()
    path = f"/api/tasks/{task['id']}"
    data = {"title": "Проверить", "priority": 3, "due": "2028-02-29"}
    assert TestClient(main.app).put(path, json=data).status_code == 404
    client.patch(path, json={"done": True})
    assert client.put(path, json=data).json() == {**task, **data, "done": True}
    for invalid in ({"due": "2027-02-29"}, {"priority": 4}, {"owner": "new"}):
        assert client.put(path, json={**data, **invalid}).status_code == 422
    assert client.put(path, json={"title": "Без срока"}).json()["due"] is None
